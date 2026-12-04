// TT-V1: what the tests of this folder share. SPEC.md put into code a second time, with regular expressions, so no
// step is shared with src/slugify.js or src/duration/index.js: both of those read their text with loops.

/** Every text made of 0 to `longest` of the `parts`, shortest first. */
export function* everyText(parts, longest) {
  let texts = [''];
  yield '';
  for (let length = 1; length <= longest; length += 1) {
    const next = [];
    for (const text of texts) {
      for (const part of parts) next.push(text + part);
    }
    yield* next;
    texts = next;
  }
}

/** slugify as SPEC.md words it: each run of other characters is one dash, none at either end, all lowercase. */
export function slug(text) {
  return text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-/, '').replace(/-$/, '').toLowerCase();
}

const DURATION = /^(?:([0-9]+)h)?(?:([0-9]+)m)?(?:([0-9]+)s)?$/;
const SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * parseDuration as SPEC.md words it: the milliseconds, or 'RangeError' for anything else. 'unsaid' marks what
 * SPEC.md does not settle: a number written with zeros in front of it (`01h`), and a total past the largest whole
 * number that a JavaScript number holds exactly.
 */
export function duration(text) {
  if (typeof text !== 'string' || text === '') return 'RangeError';
  const match = DURATION.exec(text);
  if (match === null) return 'RangeError';
  const numbers = match.slice(1);
  if (numbers.some((digits) => digits !== undefined && digits.length > 1 && digits.startsWith('0'))) return 'unsaid';
  const [hours, minutes, seconds] = numbers.map((digits) => BigInt(digits ?? '0'));
  const total = hours * 3600000n + minutes * 60000n + seconds * 1000n;
  return total > SAFE ? 'unsaid' : Number(total);
}

/** The names of the last regular-expression match that any later match would change. */
export const lastMatch = () => [RegExp.input, RegExp.lastMatch, RegExp.lastParen, RegExp.leftContext,
  RegExp.rightContext, RegExp.$1, RegExp.$2, RegExp.$3];
