import { unzipSync } from 'fflate';
import readSheets from 'read-excel-file/universal-single-thread';

// Size of the unzipped files, and of the text in the sheet.
const maxUnzippedSize = 100 * 1024 * 1024;
const maxTextLength = 20_000_000;

const plainNumber = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 15 });

process.once('message', async (file) => process.send(await read(file)));

async function read(file) {
  try {
    if (unzippedSize(file) > maxUnzippedSize) return { error: 'workbook_too_large' };
    return await readFirstSheetWithData(file);
  } catch {
    // The file comes from a visitor, so any problem reading it is a problem with the file.
    return { error: 'not_a_workbook' };
  }
}

// Reads the sizes that the zip declares. The unzipping never goes over them.
function unzippedSize(file) {
  let size = 0;
  unzipSync(file, {
    filter: ({ originalSize }) => {
      size += originalSize;
      return false;
    },
  });
  return size;
}

async function readFirstSheetWithData(file) {
  for (let number = 1; ; number++) {
    let sheets;
    try {
      sheets = await readSheets(file, { sheets: [number] });
    } catch (error) {
      if (error.name === 'SheetNotFoundError' && number > 1) return { error: 'file_empty' };
      throw error;
    }
    const [{ sheet, data }] = sheets;
    const rows = toText(data);
    if (!rows) return { error: 'workbook_too_large' };
    if (rows.length > 0) return { sheet, rows };
  }
}

// Writes the cells as a CSV would have them, without empty rows and columns.
// Returns nothing if there is too much text.
function toText(data) {
  let length = 0;
  const rows = [];
  const used = [];
  for (const cells of data) {
    const row = cells.map(cellToText);
    if (row.every((text) => text === '')) continue;
    row.forEach((text, index) => {
      if (text !== '') used[index] = true;
      length += text.length + 1;
    });
    if (length > maxTextLength) return undefined;
    rows.push(row);
  }
  return rows.map((row) => row.filter((_, index) => used[index]));
}

function cellToText(value) {
  if (value === null) return '';
  if (value instanceof Date) return dateToText(value);
  if (typeof value === 'number') {
    // Excel shows 15 digits, which hides results such as 0.30000000000000004.
    const text = String(Number(value.toPrecision(15)));
    return text.includes('e') ? plainNumber.format(value) : text;
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  return value;
}

function dateToText(value) {
  if (Number.isNaN(value.getTime())) return '';
  // Excel stores times as a fraction of a day, which is rarely exact.
  const [date, time] = new Date(Math.round(value.getTime() / 1000) * 1000).toISOString().split(/[T.]/);
  // A time with no date counts from the day before 1900.
  if (date < '1900') return time;
  return time === '00:00:00' ? date : `${date} ${time}`;
}
