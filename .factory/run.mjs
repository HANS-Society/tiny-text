// The gate's side effects: git reads and child processes. Submitted code only ever runs through `runNode` below.

import { spawn, spawnSync } from 'node:child_process';
import { accessSync, chmodSync, constants, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseTap } from './rules.mjs';

// git with the settings a repository or its owner could use to run a program turned off: no fsmonitor, no hooks,
// no external diff or text conversion, no LFS filter, no fetching.
const GIT_SAFE = [
  '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-c', 'core.quotePath=false',
  '-c', 'diff.external=', '-c', 'filter.lfs.smudge=', '-c', 'filter.lfs.process=', '-c', 'filter.lfs.required=false',
  '-c', 'protocol.allow=never', '-c', 'core.sshCommand=false',
];

function gitEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!k.startsWith('GIT_')) env[k] = v;
  return { ...env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
}

export function git(repo, args, { input, allowFail = false } = {}) {
  const r = spawnSync('git', [...GIT_SAFE, '-C', repo, ...args], { input, env: gitEnv(), maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`git could not run: ${r.error.message}`);
  if (r.status !== 0 && !allowFail) throw new Error(`git ${args[0]} failed: ${String(r.stderr).trim().split('\n')[0]}`);
  return r.status === 0 ? r.stdout : null;
}

const SAFE_REF = /^[A-Za-z0-9_./^~@{}-]{1,200}$/;

/** A commit id for a ref, or null. */
export function resolveRef(repo, ref) {
  if (!SAFE_REF.test(ref) || ref.startsWith('-')) return null;
  const out = git(repo, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], { allowFail: true });
  return out ? String(out).trim() : null;
}

/**
 * What the branch changes against `base`: [{ status: 'A'|'M'|'D'|'T', path, mode }], plus the merge base.
 * Locally (`worktree: true`) the working tree counts, untracked files included, so the agent sees what it is about to
 * commit; in CI only commits count.
 */
export function changedFiles(repo, base, { worktree = true } = {}) {
  const head = resolveRef(repo, 'HEAD');
  const baseId = resolveRef(repo, base);
  if (!head) throw new Error('no commit at HEAD');
  if (!baseId) throw new Error(`the base "${base}" is not a commit here`);
  const mergeBase = String(git(repo, ['merge-base', baseId, head])).trim();
  const args = ['diff', '--raw', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', mergeBase];
  if (!worktree) args.push(head);
  const parts = String(git(repo, args)).split('\0');
  const changes = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const m = /^:(\d{6}) (\d{6}) [0-9a-f]+ [0-9a-f]+ ([A-Z])/.exec(parts[i]);
    if (!m) break;
    changes.push({ status: m[3] === 'T' ? 'M' : m[3], path: parts[i + 1], mode: m[3] === 'D' ? m[1] : m[2] });
  }
  if (worktree) {
    for (const path of String(git(repo, ['ls-files', '-z', '--others', '--exclude-standard'])).split('\0')) {
      if (path) changes.push({ status: 'A', path, mode: null });
    }
  }
  changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { head, base: baseId, mergeBase, changes };
}

/**
 * One file from one branch of a repository, fetched by its address (contract §4.6). It goes into a fresh, empty
 * repository that is deleted afterwards, so nothing of the member's clone (its remotes, its config, its hooks) takes
 * part. On top of GIT_SAFE: only the address's own protocol (https; file only for a test's stand-in), no redirect, no
 * credential helper, no password prompt, and none of the user's or the system's git config, so no `insteadOf` can send
 * the fetch somewhere else. Returns { bytes } or { problem: 'fetch' | 'missing' | 'size' }.
 */
export function fetchFile(url, branch, path, { maxBytes, timeoutMs = 60_000 }) {
  const scheme = /^(https|file):\/\//.exec(url)?.[1];
  if (!scheme || !SAFE_REF.test(branch) || !SAFE_REF.test(path)) throw new Error('not an address the gate fetches from');
  const env = { ...gitEnv(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  delete env.SSH_ASKPASS;
  const config = [...GIT_SAFE, '-c', `protocol.${scheme}.allow=always`, '-c', 'http.followRedirects=false', '-c', 'http.sslVerify=true',
    '-c', 'credential.helper=', '-c', 'core.askPass=', '-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=20'];
  const dir = freshDir('policy');
  const run = (args) => spawnSync('git', [...config, ...args], { env, timeout: timeoutMs, maxBuffer: maxBytes + 1024 });
  try {
    if (run(['init', '-q', '--bare', '--template=', dir]).status !== 0) return { problem: 'fetch' };
    const ref = `refs/heads/${branch}`;
    if (run(['-C', dir, 'fetch', '-q', '--no-tags', '--depth=1', '--end-of-options', url, `+${ref}:${ref}`]).status !== 0) return { problem: 'fetch' };
    const size = run(['-C', dir, 'cat-file', '-s', `${ref}:${path}`]);
    if (size.status !== 0) return { problem: 'missing' };
    if (Number(String(size.stdout).trim()) > maxBytes) return { problem: 'size' };
    const blob = run(['-C', dir, 'cat-file', 'blob', `${ref}:${path}`]);
    return blob.status === 0 ? { bytes: blob.stdout } : { problem: 'missing' };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** One file at a commit, or null. Raw bytes: no filter or text conversion runs. */
export function showFile(repo, rev, path) {
  return git(repo, ['cat-file', 'blob', `${rev}:${path}`], { allowFail: true });
}

/** Write the tree of a commit into `dir` (regular files only), without touching the repository's index or work tree. */
export function writeTreeAt(repo, rev, dir) {
  const list = String(git(repo, ['ls-tree', '-r', '-z', '--full-tree', rev])).split('\0').filter(Boolean);
  const files = list.map((l) => /^(\d{6}) blob ([0-9a-f]+)\t(.+)$/.exec(l)).filter((m) => m && (m[1] === '100644' || m[1] === '100755'));
  if (!files.length) return;
  // Each path is written as it is: no part that is empty, `.`, `..` or `.git` (git refuses them; this does too).
  if (files.some((m) => m[3].split('/').some((s) => s === '' || s === '.' || s === '..' || s.toLowerCase() === '.git'))) {
    throw new Error('the tree has a path that cannot be written as it is');
  }
  const out = git(repo, ['cat-file', '--batch'], { input: `${files.map((m) => m[2]).join('\n')}\n` });
  let at = 0;
  for (const m of files) {
    const nl = out.indexOf(10, at);
    const size = Number(String(out.subarray(at, nl)).split(' ')[2]);
    const body = out.subarray(nl + 1, nl + 1 + size);
    at = nl + 1 + size + 1;
    mkdirSync(join(dir, dirname(m[3])), { recursive: true });
    writeFileSync(join(dir, m[3]), body);
  }
}

export const freshDir = (label) => realpathSync(mkdtempSync(join(tmpdir(), `factory-${label}-`)));

/** Everything at the top of `root` except `.git`: what a sandboxed child may read. */
export function readableEntries(root) {
  return readdirSync(root).filter((n) => n !== '.git').map((n) => join(root, n));
}

/**
 * Node's permission model for submitted code (Node 24): reads only inside the repository (not .git), writes only in
 * one fresh temp folder, no child processes, workers, WASI, addons or inspector, no eval. It does NOT limit the
 * network on Node 24, and Node documents it as a seat belt for trusted code, not a sandbox against hostile code.
 * Three holes the model leaves on Node 24, closed here: node:sqlite opens and writes database files anywhere (it is
 * switched off); node:v8's setFlagsFromString can turn on V8's internal functions, a way to corrupt memory (the flags
 * are frozen once node starts, so a change ends the process); a heap snapshot near the memory limit is written to the
 * current folder (diagnostic files go to the temp folder). And no inspector opens on SIGUSR1: another process of the
 * same user could otherwise send it and run code in this one.
 */
export function sandboxFlags(readPaths, writeDir) {
  return ['--permission', ...readPaths.map((p) => `--allow-fs-read=${p}`), `--allow-fs-write=${writeDir}`,
    '--disallow-code-generation-from-strings', '--no-experimental-sqlite', '--freeze-flags-after-init',
    `--diagnostic-dir=${writeDir}`, '--max-old-space-size=512', '--disable-sigusr1'];
}

/** The only environment a child gets: nothing of the caller's (no tokens, no NODE_OPTIONS). */
export function childEnv(tmp) {
  return { NODE_ENV: 'test', TZ: 'UTC', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8', HOME: tmp, TMPDIR: tmp, TMP: tmp, TEMP: tmp, NO_COLOR: '1' };
}

// --- The user split (CI only) ----------------------------------------------------------------------------------------
// On a GitHub runner, submitted code runs as another user (`nobody`): Node's permission model is a seat belt, the other
// user is the wall. The gate and the grader start every child the same way, through the functions below.

/** An executable on PATH, or null. */
function onPath(name) {
  for (const dir of (process.env.PATH ?? '').split(':').filter(Boolean)) {
    const p = join(dir, name);
    try { accessSync(p, constants.X_OK); return p; } catch { /* not here */ }
  }
  return null;
}

/**
 * The user a child runs as: { name, uid, gid } and the full paths of the tools that start and stop it (sudo, setpriv,
 * env, kill), found once, here, through this process's PATH. Throws an Error that says what is missing.
 */
export function childUser(name) {
  if (!/^[a-z_][a-z0-9_-]{0,31}$/.test(name)) throw new Error('--child-user is not a user name');
  const id = (flag) => {
    const r = spawnSync('id', [flag, name], { encoding: 'utf8' });
    const n = Number(String(r.stdout).trim());
    if (r.status !== 0 || !Number.isSafeInteger(n) || n < 0) throw new Error(`no user ${name} here`);
    return n;
  };
  const user = { name, uid: id('-u'), gid: id('-g') };
  for (const tool of ['sudo', 'setpriv', 'env', 'kill']) {
    user[tool] = onPath(tool);
    if (!user[tool]) throw new Error(`${tool} is not on PATH (the user split needs it)`);
  }
  return user;
}

/**
 * How to start `file args` as `user`: the caller is the runner's user, so it takes sudo. setpriv then drops to that
 * user with no groups and no new privileges (so neither sudo nor any setuid program works for it again), and `env -i`
 * gives the program exactly `env`. sudo closes every file descriptor from 3 up unless told otherwise; `keepFds` keeps
 * those below it open (`-C`, which sudo allows only where the sudoers file sets `closefrom_override`).
 */
export function userCommand({ file, args, env }, user, { keepFds = 0 } = {}) {
  for (const id of [user.uid, user.gid]) if (!Number.isSafeInteger(id) || id < 0) throw new RangeError('a user id is a whole number');
  return {
    file: user.sudo,
    args: ['-n', ...(keepFds ? ['-C', String(keepFds)] : []), '--', user.setpriv, `--reuid=${user.uid}`, `--regid=${user.gid}`,
      '--clear-groups', '--no-new-privs', '--', user.env, '-i', ...Object.entries(env).map(([k, v]) => `${k}=${v}`), file, ...args],
    env: {},
  };
}

/** How a group of processes of the child's user is killed: as root, through sudo (the runner's user cannot signal it). */
export function groupKillCommand(pgid, user) {
  if (!Number.isSafeInteger(pgid) || pgid < 2) throw new RangeError('not a process group');
  return { file: user.sudo, args: ['-n', '--', user.kill, '-KILL', '--', `-${pgid}`] };
}

let childRoot = null;
/**
 * A child's own temp folder. Without the user split, a fresh folder only this user can open. With it, a folder the
 * child's user can write (0777) inside one this user owns that no one else can list (0711), so a child cannot find
 * another child's folder.
 */
export function childTemp(label, user = null) {
  if (!user) return freshDir(label);
  if (!childRoot) { childRoot = freshDir('children'); chmodSync(childRoot, 0o711); }
  const dir = realpathSync(mkdtempSync(join(childRoot, `${label}-`)));
  chmodSync(dir, 0o777);
  return dir;
}

/** A tree this user wrote, opened to the child's user for reading only: folders 0755, files 0644. */
export function openToRead(dir) {
  chmodSync(dir, 0o755);
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) openToRead(p);
    else if (e.isFile()) chmodSync(p, 0o644);
  }
}

/**
 * Run node with `args` and stop it at the time or output limit. Never throws for the child's own failure.
 * `tmp` is the child's own fresh folder: it is deleted when the child has gone, with whatever the child wrote there.
 * With `user`, the child runs as that user (userCommand), in a process group of its own; at a limit the whole group is
 * killed as root, but only while the child has not exited, since its group's id can be reused once it has.
 */
export function runNode(args, { cwd, tmp, timeoutMs, outputBytes, user = null }) {
  return new Promise((resolve) => {
    const cmd = user ? userCommand({ file: process.execPath, args, env: childEnv(tmp) }, user) : { file: process.execPath, args, env: childEnv(tmp) };
    const child = spawn(cmd.file, cmd.args, { cwd, env: cmd.env, detached: Boolean(user), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const out = [], err = [];
    let size = 0, timedOut = false, overflow = false, stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const running = child.exitCode === null && child.signalCode === null;
      if (user && running && child.pid) {
        const kill = groupKillCommand(child.pid, user);
        spawnSync(kill.file, kill.args, { stdio: 'ignore', env: {}, timeout: 10_000 });
      } else if (!user) {
        try { child.kill('SIGKILL'); } catch { /* already gone */ }
      }
      // Something the child left behind may still hold its output open: stop reading, so the run ends here.
      child.stdout.destroy();
      child.stderr.destroy();
    };
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeoutMs);
    const take = (into) => (chunk) => {
      size += chunk.length;
      if (size > outputBytes) { overflow = true; stop(); return; }
      into.push(chunk);
    };
    child.stdout.on('data', take(out));
    child.stderr.on('data', take(err));
    child.on('error', (e) => { err.push(Buffer.from(String(e.message))); });
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      try { rmSync(tmp, { recursive: true, force: true }); } catch { /* the child's user left files this user cannot remove */ }
      resolve({ status, signal, timedOut, overflow, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

// Every run below ends its node options with `--`, so the next word is always a file to run, never an option: a name
// that comes from the policy (a step, a test) cannot add a flag such as --allow-child-process (contract §4.6).
// `opts.user`: the user split (childUser), in CI only. The tree must then be readable by that user.

/** Run one test file under the permission model; the verdict is the parent's (rules.testVerdict). */
export async function runTestFile(root, file, limits, { user = null } = {}) {
  const tmp = childTemp('t', user);
  const run = await runNode([...sandboxFlags(readableEntries(root), tmp), '--test-reporter=tap', '--', file], { cwd: root, tmp, user, ...pick(limits) });
  return { ...run, file, tap: parseTap(run.stdout) };
}

/** `node --check` on one file, under the permission model (it parses, it does not run). */
export function checkSyntax(root, file, limits, { user = null } = {}) {
  const tmp = childTemp('s', user);
  return runNode([...sandboxFlags(readableEntries(root), tmp), '--check', '--', file], { cwd: root, tmp, user, ...pick(limits) });
}

/** A build or lint step the policy names: `node <script> ...` only, under the permission model; argv[1] is the script. */
export function runStep(root, argv, limits, { user = null } = {}) {
  const tmp = childTemp('b', user);
  return runNode([...sandboxFlags(readableEntries(root), tmp), '--', ...argv.slice(1)], { cwd: root, tmp, user, ...pick(limits) });
}

/**
 * Line coverage of `include` while `files` run, under the same permission model as every other run. Node collects
 * coverage through its inspector and a folder in TMPDIR, so this run alone may also read its own temp folder and use
 * the inspector (it still reads nothing else, writes only there, starts no program). Each test file runs on its own
 * (`--test` would need to read the whole work tree, .git included), its report comes back on stdout (a report file
 * would need fsync, which the model blocks), and a line counts as run when any file's run reached it.
 * The code under test can still print a report of its own: the number is a check on honest work, not a proof.
 */
export async function runCoverage(root, files, include, limits, { user = null } = {}) {
  const hits = new Map(); // source file → Map(line → count)
  let last = null;
  for (const file of files) {
    const tmp = childTemp('c', user);
    const args = [...sandboxFlags(readableEntries(root), tmp), `--allow-fs-read=${tmp}`, '--allow-inspector',
      '--experimental-test-coverage', ...include.map((f) => `--test-coverage-include=${f}`),
      '--test-reporter=lcov', '--test-reporter-destination=stdout', '--', file];
    last = await runNode(args, { cwd: root, tmp, user, timeoutMs: limits.testTimeoutMs, outputBytes: limits.outputBytes });
    let sf = null;
    for (const line of last.stdout.split('\n')) {
      let m;
      if (line.startsWith('SF:')) { sf = line.slice(3); if (!hits.has(sf)) hits.set(sf, new Map()); }
      else if (line === 'end_of_record') sf = null;
      else if (sf && (m = /^DA:(\d+),(\d+)/.exec(line))) hits.get(sf).set(m[1], (hits.get(sf).get(m[1]) ?? 0) + Number(m[2]));
    }
  }
  const lcov = [...hits].map(([sf, lines]) => [`SF:${sf}`, ...[...lines].map(([n, c]) => `DA:${n},${c}`),
    `LF:${lines.size}`, `LH:${[...lines.values()].filter((c) => c > 0).length}`, 'end_of_record'].join('\n')).join('\n');
  return { ...last, lcov };
}

const pick = (limits) => ({ timeoutMs: limits.testTimeoutMs, outputBytes: limits.outputBytes });
