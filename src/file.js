import { parseCsv } from './csv.js';
import { parseExcel } from './excel.js';
import { FileError } from './table.js';

const zipSignature = Buffer.from('PK\x03\x04', 'latin1');
// Both .xls files and .xlsx files with a password start like this.
const oldOfficeSignature = Buffer.from('d0cf11e0a1b11ae1', 'hex');

// Looks at the contents, because names and content types can be wrong.
export async function readFile(buffer) {
  if (startsWith(buffer, zipSignature)) return parseExcel(buffer);
  if (startsWith(buffer, oldOfficeSignature)) throw new FileError('old_or_protected_workbook');
  return parseCsv(buffer);
}

function startsWith(buffer, signature) {
  return buffer.subarray(0, signature.length).equals(signature);
}
