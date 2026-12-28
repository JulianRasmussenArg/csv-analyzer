const currency = String.raw`(?:[$€£]\s?)?`;
const dotDecimal = new RegExp(String.raw`^-?${currency}(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$`);
const commaDecimal = new RegExp(String.raw`^-?${currency}(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?$`);
// Codes such as 00123 would lose their zeros if they were read as numbers.
const leadingZero = /^-?0\d/;

const isoDate = /^(\d{4})-(\d{2})(?:-(\d{2})(?:[T ]\d{2}:\d{2}.*)?)?$/;
const slashDate = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/;
// Months such as 202512, which are common in official statistics.
const compactMonth = /^((?:19|20)\d{2})(0[1-9]|1[0-2])$/;
// Fewer different values than this could be ordinary numbers that happen to look like months.
const minCompactMonths = 3;

// How data exports write a missing value.
const missing = /^(?:n\/?a|#n\/a|nan|null|-)$/i;

// Returns { type } plus what is needed to read its values: `decimal` for numbers,
// and `dayFirst` for dates such as 31/12/2025. `ambiguous` means that every date
// could also be read with the month first.
// A column only gets a type if every value that isn't empty or missing fits it.
export function detectType(values, { decimalCommaLikely = false } = {}) {
  const filled = values.filter((value) => value !== '' && !missing.test(value));
  if (filled.length === 0) return { type: 'text' };

  if (filled.every((value) => compactMonth.test(value)) && new Set(filled).size >= minCompactMonths) {
    return { type: 'date' };
  }

  if (!filled.some((value) => leadingZero.test(value)) && !mixesCurrencies(filled)) {
    const dot = filled.every((value) => dotDecimal.test(value));
    const comma = filled.every((value) => commaDecimal.test(value));
    // "1.234" fits both formats, so the file's delimiter breaks the tie.
    if (comma && (!dot || decimalCommaLikely)) return { type: 'number', decimal: ',' };
    if (dot) return { type: 'number', decimal: '.' };
  }

  if (filled.every((value) => isoDate.test(value) || slashDate.test(value))) {
    const dayFirst = filled.every((value) => toIsoDate(value, true));
    const monthFirst = filled.every((value) => toIsoDate(value, false));
    if (dayFirst || monthFirst) {
      if (!filled.some((value) => slashDate.test(value))) return { type: 'date' };
      return { type: 'date', dayFirst, ...(dayFirst && monthFirst && { ambiguous: true }) };
    }
  }
  return { type: 'text' };
}

// Turns a cell into a number, an ISO date string or text; empty cells become null.
// Text keeps values such as NA, which could be a real code.
export function parseValue(value, { type, decimal, dayFirst }) {
  if (value === '' || (type !== 'text' && missing.test(value))) return null;
  if (type === 'number') {
    const digits = value.replace(decimal === ',' ? /[^\d,-]/g : /[^\d.-]/g, '');
    return Number(digits.replace(',', '.'));
  }
  if (type === 'date') return toIsoDate(value, dayFirst);
  return value;
}

// Adding up different currencies would give a meaningless total.
function mixesCurrencies(values) {
  return new Set(values.map((value) => /[$€£]/.exec(value)?.[0]).filter(Boolean)).size > 1;
}

// Returns null if the date does not exist.
function toIsoDate(value, dayFirst) {
  const compact = compactMonth.exec(value);
  if (compact) return `${compact[1]}-${compact[2]}`;
  const iso = isoDate.exec(value);
  if (iso) {
    const [, year, month, day = '01'] = iso;
    return isRealDate(Number(year), Number(month), Number(day)) ? value.replace(' ', 'T') : null;
  }
  const [, first, second, year] = slashDate.exec(value);
  const [day, month] = dayFirst ? [first, second] : [second, first];
  if (!isRealDate(Number(year), Number(month), Number(day))) return null;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function isRealDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}
