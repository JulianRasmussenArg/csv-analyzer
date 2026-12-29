import { parse } from 'csv-parse/sync';
import { createTable, FileError } from './table.js';

const delimiters = [',', ';', '\t', '|'];

export function parseCsv(buffer) {
  const text = decode(buffer);
  if (!text.trim()) throw new FileError('file_empty');
  if (text.includes('\0')) throw new FileError('not_a_csv');

  const delimiter = detectDelimiter(text);
  return createTable(readRecords(text, delimiter), { decimalCommaLikely: delimiter === ';' });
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
      throw new FileError('inconsistent_columns', { line: error.lines });
    }
    if (error.code?.startsWith('CSV_')) throw new FileError('not_a_csv');
    throw error;
  }
}
