// TT-V1: slugify after the fix of TT-A1-1, which replaced its regular expressions with a loop.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { slugify } from '../../../src/slugify.js';

test('a slug is its own slug: nothing is left for a second pass to change', () => {
  for (const text of ['Hello World', '  --a   b--  ', 'R2 / D2', 'Top 10 lists', 'a', '0', '']) {
    const slug = slugify(text);
    assert.equal(slugify(slug), slug, JSON.stringify(text));
  }
});
