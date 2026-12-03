import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDuration } from '../../../src/duration/index.js';

test('equivalent unit breakdowns give the same millisecond total', () => {
  for (const text of ['2h3m4s', '123m4s', '2h184s', '7384s']) {
    assert.equal(parseDuration(text), 7_384_000, text);
  }
});

test('consecutive seconds stay distinct across the unsigned 32-bit millisecond boundary', () => {
  assert.equal(parseDuration('1193h2m47s'), 4_294_967_000);
  assert.equal(parseDuration('1193h2m48s'), 4_294_968_000);
});

test('zero-valued components still occupy their unit in the sequence', () => {
  assert.equal(parseDuration('0h0m0s'), 0);
  for (const text of ['0h0m0h', '0h0m0m', '0h0s0m', '0m0s0s']) {
    assert.throws(() => parseDuration(text), RangeError, text);
  }
});

test('a trailing number needs a unit even when all preceding components are valid', () => {
  for (const text of ['2h03m04', '2h03s00', '2h03m04s0']) {
    assert.throws(() => parseDuration(text), RangeError, text);
  }
});
