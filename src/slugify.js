// TT-1 builds this (tasks/TT-1.md).

/** A URL slug: lowercase ASCII letters and digits, words joined by single dashes. */
export function slugify(text) {
  if (typeof text !== 'string') throw new TypeError('slugify takes a string');
  let slug = '';
  let needsDash = false;
  for (const char of text) {
    const digit = char >= '0' && char <= '9';
    const upper = char >= 'A' && char <= 'Z';
    const lower = char >= 'a' && char <= 'z';
    if (digit || upper || lower) {
      if (needsDash) slug += '-';
      slug += upper ? char.toLowerCase() : char;
      needsDash = false;
    } else {
      needsDash = slug.length > 0;
    }
  }
  return slug;
}
