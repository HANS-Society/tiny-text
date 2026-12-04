// TT-V1: "two pure functions" (SPEC.md), checked on both tools at once. The finding TT-A1-1 was about slugify and one
// text; here every path of both functions is tried: an answer, an empty answer, and each kind of refusal.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDuration } from '../../../src/duration/index.js';
import { slugify } from '../../../src/slugify.js';
import { lastMatch } from './reference.mjs';

/** What a call does: its answer, or the kind of error it throws. */
function outcome(call) {
  try {
    return call();
  } catch (error) {
    if (error instanceof TypeError) return 'TypeError';
    return error instanceof RangeError ? 'RangeError' : `another error: ${error}`;
  }
}

const CALLS = [
  [() => slugify('R2 / D2'), 'r2-d2'],
  [() => slugify('  --Hello,   World!--  '), 'hello-world'],
  [() => slugify(''), ''],
  [() => slugify('--- !!! ---'), ''],
  [() => slugify('already-a-slug-123'), 'already-a-slug-123'],
  [() => slugify(42), 'TypeError'],
  [() => slugify(null), 'TypeError'],
  [() => parseDuration('1h30m'), 5400000],
  [() => parseDuration('1h1m1s'), 3661000],
  [() => parseDuration('0s'), 0],
  [() => parseDuration(''), 'RangeError'],
  [() => parseDuration('5d'), 'RangeError'],
  [() => parseDuration('1m1h'), 'RangeError'],
  [() => parseDuration('1h30'), 'RangeError'],
  [() => parseDuration(90), 'RangeError'],
];

test('no call of either function changes the last regular-expression match, whether it answers or refuses', () => {
  for (const [call, expected] of CALLS) {
    /(alpha)(beta)(gamma)/.exec('before-alphabetagamma-after');
    const before = lastMatch();
    const actual = outcome(call);
    const after = lastMatch();
    assert.equal(actual, expected);
    assert.deepEqual(after, before);
  }
});

test('the same call gives the same answer, whatever was called before it and however often', () => {
  const expected = CALLS.map(([, answer]) => answer);
  assert.deepEqual(CALLS.map(([call]) => outcome(call)), expected);
  assert.deepEqual(CALLS.toReversed().map(([call]) => outcome(call)).reverse(), expected);
  for (let round = 0; round < 50; round += 1) assert.deepEqual(CALLS.map(([call]) => outcome(call)), expected);
});

test('neither function looks at the locale or the clock: both answer the same with those switched off', () => {
  // Capital I, a dotted capital I and a dotless i: a slug made by the rules of a Turkish locale would differ.
  const turkish = `ISTANBUL ${String.fromCodePoint(0x130)}stanbul D${String.fromCodePoint(0x131)}yarbakIr`;
  const calls = () => [...CALLS.map(([call]) => outcome(call)), slugify(turkish), slugify('TITLE I II III')];
  const before = calls();
  const consulted = [];
  const owners = [[Date, 'now'], [String.prototype, 'toLocaleLowerCase'], [String.prototype, 'toLocaleUpperCase'],
    [String.prototype, 'localeCompare'], [String.prototype, 'normalize'], [Number.prototype, 'toLocaleString'],
    [BigInt.prototype, 'toLocaleString']];
  if (typeof Intl === 'object') owners.push([Intl, 'Collator'], [Intl, 'NumberFormat'], [Intl, 'DateTimeFormat']);
  const saved = owners.map(([owner, name]) => [owner, name, Object.getOwnPropertyDescriptor(owner, name)]);
  let during;
  try {
    for (const [owner, name] of saved) {
      const value = () => {
        consulted.push(name);
        throw new Error(`${name} was called`);
      };
      Object.defineProperty(owner, name, { value, configurable: true, writable: true });
    }
    during = calls();
  } finally {
    for (const [owner, name, descriptor] of saved) Object.defineProperty(owner, name, descriptor);
  }
  assert.deepEqual(consulted, []);
  assert.deepEqual(during, before);
  assert.deepEqual(before.slice(-2), ['istanbul-stanbul-d-yarbakir', 'title-i-ii-iii']);
});

test('a text object is not read as a text by either function, and its conversions are never called', () => {
  let conversions = 0;
  const convert = () => {
    conversions += 1;
    return '1h';
  };
  for (const value of [new String('1h'), { toString: convert, valueOf: convert }, { [Symbol.toPrimitive]: convert }]) {
    assert.equal(outcome(() => slugify(value)), 'TypeError');
    assert.equal(outcome(() => parseDuration(value)), 'RangeError');
  }
  assert.equal(conversions, 0);
});
