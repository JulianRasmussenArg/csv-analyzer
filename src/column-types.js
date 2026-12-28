const currency = String.raw`(?:[$€£]\s?)?`;
const dotDecimal = new RegExp(String.raw`^-?${currency}(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$`);
const commaDecimal = new RegExp(String.raw`^-?${currency}(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$`);
// Codes such as 00123 would lose their zeros if they were read as numbers.
const leadingZero = /^-?0\d/;

const isoDate = /^(\d{4})-(\d{2})(?:-(\d{2})(?:[T ]\d{2}:\d{2}.*)?)?$/;
const slashDate = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/;

// Returns { type } and, for numbers, the decimal separator the column uses.
// A column only gets a type if every non-empty value fits it.
export function detectType(values, { decimalCommaLikely = false } = {}) {
  const filled = values.filter((value) => value !== '');
  if (filled.length === 0) return { type: 'text' };

  if (!filled.some((value) => leadingZero.test(value))) {
    const dot = filled.every((value) => dotDecimal.test(value));
    const comma = filled.every((value) => commaDecimal.test(value));
    // "1.234" fits both formats, so the file's delimiter breaks the tie.
    if (comma && (!dot || decimalCommaLikely)) return { type: 'number', decimal: ',' };
    if (dot) return { type: 'number', decimal: '.' };
  }

  if (filled.every(isDate)) return { type: 'date' };
  return { type: 'text' };
}

function isDate(value) {
  const iso = isoDate.exec(value);
  if (iso) return isRealDate(Number(iso[1]), Number(iso[2]), Number(iso[3] ?? 1));

  const slash = slashDate.exec(value);
  if (!slash) return false;
  const [first, second, year] = slash.slice(1).map(Number);
  return isRealDate(year, second, first) || isRealDate(year, first, second);
}

function isRealDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
