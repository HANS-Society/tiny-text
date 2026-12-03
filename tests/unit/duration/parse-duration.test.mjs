import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDuration } from '../../../src/duration/index.js';

test('accepts all ordered subsets, including zero and components above 59', () => {
  for (const [text, ms] of [
    ['0h', 0], ['075m', 4_500_000], ['90s', 90_000], ['1h75m', 8_100_000],
    ['2h5s', 7_205_000], ['2m90s', 210_000], ['0h00m001s', 1_000],
  ]) assert.equal(parseDuration(text), ms, text);
});

test('consumes the whole string and requires unsigned ASCII integers', () => {
  for (const text of [
    '', 's', '1', '1h2', '1hs', '1h2h', '1s2m', '1m2h', '1s2s', '1H', '1d',
    '+1s', '-1s', '1.5h', '1e3s', ' 1s', '1h 2m', '1s\n', '\uFF11s', '1s\u2028',
  ]) assert.throws(() => parseDuration(text), RangeError, JSON.stringify(text));
});

test('rejects nonstrings without invoking their conversion methods', () => {
  for (const input of [null, undefined, 0, 1n, Symbol('s'), ['1s'], { toString() { return '1s'; } }]) {
    assert.throws(() => parseDuration(input), RangeError);
  }
});

test('converts the combined millisecond count to a number only once', () => {
  const expected = Number(9_007_199_254_740_993n * 3_600_000n + 61_000n);
  assert.equal(parseDuration('9007199254740993h1m1s'), expected);
  assert.equal(parseDuration('0'.repeat(400) + '1s'), 1_000);
  assert.throws(() => parseDuration('9'.repeat(306) + 'h'), RangeError);
  assert.throws(() => parseDuration('9'.repeat(400) + 's'), RangeError);
});
