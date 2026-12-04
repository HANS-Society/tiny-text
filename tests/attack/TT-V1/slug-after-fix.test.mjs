// TT-V1: slugify after the fix of TT-A1-1, which replaced its regular expressions with a loop.
// The loop is checked against SPEC.md put into code a second time (reference.mjs), one character and one text at a
// time. Characters outside ASCII are built from their code points, so this file holds none of them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify } from '../../../src/slugify.js';
import { everyText, slug } from './reference.mjs';

const hex = (code) => `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;

test('a slug is its own slug: nothing is left for a second pass to change', () => {
  for (const text of ['Hello World', '  --a   b--  ', 'R2 / D2', 'Top 10 lists', 'a', '0', '']) {
    const made = slugify(text);
    assert.equal(slugify(made), made, JSON.stringify(text));
  }
});

test('every code unit from U+0000 to U+FFFF is kept only when it is an ASCII letter or digit', () => {
  let kept = 0;
  for (let code = 0; code <= 0xffff; code += 1) {
    const char = String.fromCharCode(code);
    const keeps = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
    const lower = keeps ? String.fromCharCode(code >= 65 && code <= 90 ? code + 32 : code) : '';
    const expected = keeps
      ? [lower, `l${lower}r`, `${lower}r`, `l${lower}`, `l${lower}${lower}r`]
      : ['', 'l-r', 'r', 'l', 'l-r'];
    const actual = [char, `L${char}R`, `${char}R`, `L${char}`, `L${char}${char}R`].map((text) => slugify(text));
    if (actual.join(' ') !== expected.join(' ')) assert.fail(`${hex(code)}: ${actual.join(' ')}`);
    if (keeps) kept += 1;
  }
  assert.equal(kept, 62);
});

test('characters past U+FFFF, and look-alikes of ASCII letters and digits, are separators', () => {
  for (let plane = 1; plane <= 16; plane += 1) {
    for (const offset of [0x0, 0x1, 0x30, 0x41, 0x61, 0xfffd, 0xffff]) {
      const char = String.fromCodePoint(plane * 0x10000 + offset);
      assert.equal(slugify(`A${char}b`), 'a-b', hex(plane * 0x10000 + offset));
      assert.equal(slugify(`${char}${char}9${char}`), '9', hex(plane * 0x10000 + offset));
    }
  }
  // Mathematical bold A and 0, fullwidth A, a and 0, Cyrillic A and a, the Kelvin sign, the long s, the dotless i
  // and the dotted capital I: the last four change to an ASCII letter when their case is changed.
  for (const point of [0x1d400, 0x1d7ce, 0xff21, 0xff41, 0xff10, 0x410, 0x430, 0x212a, 0x17f, 0x131, 0x130]) {
    assert.equal(slugify(`x${String.fromCodePoint(point)}Y`), 'x-y', hex(point));
  }
});

test('every text of up to 6 characters over letters, digits and separators reads as SPEC.md words it', () => {
  // The last two are a small e with an acute accent and an emoji past U+FFFF.
  const parts = ['a', 'Z', '7', '-', ' ', '_', String.fromCodePoint(0xe9), String.fromCodePoint(0x1f642)];
  let count = 0;
  for (const text of everyText(parts, 6)) {
    const made = slugify(text);
    if (made !== slug(text)) assert.fail(`${JSON.stringify(text)} gives ${made}, SPEC.md gives ${slug(text)}`);
    count += 1;
  }
  assert.equal(count, 299593);
});

test('long mixed texts: only a-z, 0-9 and single inner dashes come out, with every kept character in order', () => {
  // After the ASCII part: a small e with an acute accent, a dotted capital I, an emoji and a lone surrogate.
  const others = String.fromCodePoint(0xe9, 0x130, 0x1f642, 0xd800);
  const alphabet = `abcXYZ019 -_.,;:!?/\\'"()[]{}<>@#$%^&*+=|~\t\n${others}`;
  let state = 12345;
  for (let round = 0; round < 300; round += 1) {
    let text = '';
    for (let index = 0; index < 400; index += 1) {
      state = (state * 48271) % 2147483647;
      text += alphabet[state % alphabet.length];
    }
    const made = slugify(text);
    assert.match(made, /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/);
    assert.equal(made.replaceAll('-', ''), text.replace(/[^A-Za-z0-9]/g, '').toLowerCase());
    assert.equal(made, slug(text));
    assert.equal(slugify(made), made);
  }
});

test('texts of up to a million and a half characters are read in one pass, whatever they are made of', () => {
  const words = 'Ab9'.repeat(100000);
  const gaps = ' -_'.repeat(100000);
  assert.equal(slugify(words), 'ab9'.repeat(100000));
  assert.equal(slugify(gaps), '');
  assert.equal(slugify(`${gaps}${words}${gaps}${words}${gaps}`), `${'ab9'.repeat(100000)}-${'ab9'.repeat(100000)}`);
  assert.equal(slugify('a '.repeat(200000)), `${'a-'.repeat(199999)}a`);
});
