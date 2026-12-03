import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify } from '../../../src/slugify.js';

test('slug formatting preserves the previous regular expression match', () => {
  /(alpha)(beta)/.exec('before-alphabeta-after');
  const before = [RegExp.lastMatch, RegExp.$1, RegExp.$2];
  const slug = slugify('R2 / D2');
  const after = [RegExp.lastMatch, RegExp.$1, RegExp.$2];
  assert.equal(slug, 'r2-d2');
  assert.deepEqual(after, before);
});
