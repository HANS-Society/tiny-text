// TT-V1: parseDuration against the three clauses of SPEC.md put into code a second time (reference.mjs).
// Where SPEC.md does not settle an answer (zeros in front of a number, a total too large for an exact number), these
// tests ask only for what clause 3 always asks: milliseconds as a number, or a RangeError.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDuration } from '../../../src/duration/index.js';
import { duration, everyText } from './reference.mjs';

/** What parseDuration answers: the milliseconds, or the kind of error it throws. */
function answer(text) {
  try {
    return parseDuration(text);
  } catch (error) {
    return error instanceof RangeError ? 'RangeError' : `another error: ${error}`;
  }
}

/** Compares parseDuration with SPEC.md on one text, and counts the text in `seen`. */
function compare(text, seen) {
  const expected = duration(text);
  const actual = answer(text);
  const shown = JSON.stringify(text);
  if (expected === 'unsaid') {
    if (actual !== 'RangeError' && !Number.isFinite(actual)) assert.fail(`${shown} gives ${String(actual)}`);
    seen.unsaid += 1;
    return;
  }
  if (actual !== expected) assert.fail(`${shown}: parseDuration gives ${String(actual)}, SPEC.md ${expected}`);
  seen[expected === 'RangeError' ? 'refused' : 'read'] += 1;
}

test('every text of up to 6 characters over digits, the three units and near misses reads as SPEC.md words it', () => {
  const seen = { read: 0, refused: 0, unsaid: 0 };
  for (const text of everyText(['0', '1', '5', 'h', 'm', 's', ' ', 'H'], 6)) compare(text, seen);
  assert.equal(seen.read + seen.refused + seen.unsaid, 299593);
  assert.equal(seen.read > 1000 && seen.unsaid > 100 && seen.refused > 290000, true, JSON.stringify(seen));
});

test('every text of up to 6 runs of digits and units reads as SPEC.md words it', () => {
  const seen = { read: 0, refused: 0, unsaid: 0 };
  for (const text of everyText(['0', '1', '12', '345', 'h', 'm', 's'], 6)) compare(text, seen);
  assert.equal(seen.read + seen.refused + seen.unsaid, 137257);
  assert.equal(seen.read > 500 && seen.refused > 100000, true, JSON.stringify(seen));
});

test('each of the seven ways to leave units out adds up to the same milliseconds as plain arithmetic', () => {
  const amounts = [0, 1, 9, 10, 59, 60, 61, 99, 100, 999, 1000, 3599, 3600, 86399, 86400, 123456789];
  let count = 0;
  for (let mask = 1; mask <= 7; mask += 1) {
    for (const hours of mask & 4 ? amounts : [null]) {
      for (const minutes of mask & 2 ? amounts : [null]) {
        for (const seconds of mask & 1 ? amounts : [null]) {
          const text = `${hours === null ? '' : `${hours}h`}${minutes === null ? '' : `${minutes}m`}`
            + `${seconds === null ? '' : `${seconds}s`}`;
          const expected = (hours ?? 0) * 3600000 + (minutes ?? 0) * 60000 + (seconds ?? 0) * 1000;
          if (parseDuration(text) !== expected) assert.fail(`${text} gives ${parseDuration(text)}, not ${expected}`);
          count += 1;
        }
      }
    }
  }
  assert.equal(count, 3 * 16 + 3 * 16 * 16 + 16 * 16 * 16);
});

test('the answer is exact up to the largest whole second that a number holds exactly', () => {
  const top = 9007199254740n; // the whole seconds in Number.MAX_SAFE_INTEGER milliseconds
  assert.equal(top * 1000n <= BigInt(Number.MAX_SAFE_INTEGER) && (top + 1n) * 1000n > 2n ** 53n, true);
  for (const text of [`${top}s`, `${top / 60n}m${top % 60n}s`, `${top / 3600n}h${(top % 3600n) / 60n}m${top % 60n}s`,
    `${top / 3600n}h${top % 3600n}s`, `${top / 3600n}h${(top % 3600n) / 60n}m`]) {
    assert.equal(BigInt(parseDuration(text)), top * 1000n, text);
  }
  let previous = top * 1000n + 1000n;
  for (let below = 0n; below < 2000n; below += 1n) {
    const milliseconds = BigInt(parseDuration(`${top - below}s`));
    assert.equal(milliseconds, (top - below) * 1000n);
    assert.equal(previous - milliseconds, 1000n);
    previous = milliseconds;
  }
});

test('units are the lowercase letters h, m and s alone: longer and other names of units are refused', () => {
  const refused = ['1H', '1M', '1S', '1hr', '1hrs', '1min', '1sec', '1ms', '5ms', '1us', '1d', '1w', '1y', '1h30', '90',
    '1h30m15', 'h', 'm', 's', 'hms', '1hms', '1h1ms', '1 h', '1h ', '1h,30m', '1h:30m', '1:30', '01:30:00', 'PT1H',
    '1h30m15s20', '1.h', '1h.5m', '1h-30m', '1h+30m', '0x10s', '1e3s', '1_000s', '1,000s', 'NaNs', 'Infinitys'];
  for (const text of refused) assert.equal(answer(text), 'RangeError', text);
  assert.equal(parseDuration('1m30s'), 90000);
  assert.equal(parseDuration('1h30s'), 3630000);
});

test('a value that is not a string is a RangeError, and none of its conversions is called', () => {
  let conversions = 0;
  const convert = () => {
    conversions += 1;
    return '1s';
  };
  const values = [undefined, null, 0, 1, 1000, NaN, 1n, true, false, Symbol('1s'), {}, [], ['1s'], new String('1s'),
    { toString: convert }, { valueOf: convert }, { [Symbol.toPrimitive]: convert }, convert, new Date(0)];
  for (const value of values) assert.equal(answer(value), 'RangeError', typeof value);
  assert.equal(answer(), 'RangeError');
  assert.equal(conversions, 0);
});
