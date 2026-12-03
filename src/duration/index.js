const UNITS = 'hms';
const MILLISECONDS = [3_600_000n, 60_000n, 1_000n];
const MAX_MILLISECONDS = BigInt(Number.MAX_VALUE);

/** Return milliseconds for a nonempty sequence of whole hours, minutes and seconds in that order. */
export function parseDuration(text) {
  if (typeof text !== 'string' || text.length === 0) throw new RangeError('expected a duration');

  let total = 0n;
  let value = 0n;
  let hasDigits = false;
  let lastUnit = -1;
  for (const character of text) {
    if (character >= '0' && character <= '9') {
      value = value * 10n + BigInt(character);
      if (value > MAX_MILLISECONDS) throw new RangeError('duration is too large');
      hasDigits = true;
      continue;
    }
    const unit = UNITS.indexOf(character);
    if (!hasDigits || unit <= lastUnit) throw new RangeError('expected digits and units in h, m, s order');
    total += value * MILLISECONDS[unit];
    lastUnit = unit;
    value = 0n;
    hasDigits = false;
  }

  if (hasDigits) throw new RangeError('missing duration unit');
  if (total > MAX_MILLISECONDS) throw new RangeError('duration is too large');
  return Number(total);
}
