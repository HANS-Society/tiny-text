import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify } from '../../../src/slugify.js';

test('each ASCII code point is classified correctly between two kept characters', () => {
  const keep = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  for (let code = 0; code < 128; code += 1) {
    const char = String.fromCharCode(code);
    const middle = keep.includes(char) ? char.toLowerCase() : '-';
    assert.equal(slugify('L' + char + 'R'), 'l' + middle + 'r', 'ASCII code ' + code);
  }
});

test('combining marks, lone surrogates and emoji form single separator runs', () => {
  assert.equal(slugify('A\u0301\uD800!\u{1F642}\uDC00B\u0301'), 'a-b');
  assert.equal(slugify('\uDC00\u0301\u{1F642}\uD800'), '');
  assert.equal(slugify('1\u0130\u212A\uFF19' + '0'), '1-0');
});

test('long runs at both ends and between words yield a stable slug', () => {
  const separators = '!\n_-'.repeat(1024);
  const text = separators + 'R2' + separators + 'D2' + separators;
  const slug = slugify(text);
  assert.equal(slug, 'r2-d2');
  assert.equal(slugify(slug), slug);
});

test('objects with a string conversion still raise TypeError without being converted', () => {
  let conversions = 0;
  const input = { [Symbol.toPrimitive]() { conversions += 1; return 'ABC'; } };
  assert.throws(() => slugify(input), TypeError);
  assert.equal(conversions, 0);
});
