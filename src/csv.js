import { parse } from 'csv-parse/sync';
import { detectType } from './column-types.js';

// Keeps what the agent has to read, and what it costs, within reason.
const maxColumns = 200;
const maxNameLength = 100;
const delimiters = [',', ';', '\t', '|'];

// `code` is what the API returns; `details` fills in the translated message.
export class CsvError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

export function parseCsv(buffer) {
  const text = decode(buffer);
  if (!text.trim()) throw new CsvError('file_empty');
  if (text.includes('\0')) throw new CsvError('not_a_csv');

  const delimiter = detectDelimiter(text);
  const [header, ...rows] = readRecords(text, delimiter);
  if (rows.length === 0) throw new CsvError('no_rows');
  if (header.length > maxColumns) throw new CsvError('too_many_columns', { max: maxColumns });

  const columns = uniqueNames(header).map((name, index) => ({
    name,
    ...detectType(rows.map((row) => row[index]), { decimalCommaLikely: delimiter === ';' }),
  }));
  return { columns, rows };
}

function decode(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return new TextDecoder('utf-16le').decode(buffer);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    // Excel on Windows often saves CSV files in this encoding.
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

// Picks the delimiter that appears most in the header, ignoring quoted text.
function detectDelimiter(text) {
  const header = text.trimStart().replace(/"(?:[^"]|"")*"/g, '').split(/\r\n|\r|\n/, 1)[0];
  const count = (delimiter) => header.split(delimiter).length;
  return delimiters.reduce((best, next) => (count(next) > count(best) ? next : best));
}

function readRecords(text, delimiter) {
  try {
    return parse(text, {
      delimiter,
      trim: true,
      skip_empty_lines: true,
      skip_records_with_empty_values: true,
    });
  } catch (error) {
    if (error.code === 'CSV_RECORD_INCONSISTENT_FIELDS_LENGTH') {
      throw new CsvError('inconsistent_columns', { line: error.lines });
    }
    if (error.code?.startsWith('CSV_')) throw new CsvError('not_a_csv');
    throw error;
  }
}

function uniqueNames(header) {
  const used = new Set();
  return header.map((original, index) => {
    const base = original.slice(0, maxNameLength) || `Column ${index + 1}`;
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base} (${n})`;
    used.add(name);
    return name;
  });
}
