import { detectType } from './column-types.js';

// Keeps what the agent has to read, and what it costs, within reason.
const maxColumns = 200;
const maxNameLength = 100;

// `code` is what the API returns; `details` fills in the translated message.
export class FileError extends Error {
  constructor(code, details = {}) {
    super(code);
    this.code = code;
    this.details = details;
  }
}

// Takes rows of text, with the column names in the first one.
export function createTable([header, ...rows], typeOptions) {
  if (rows.length === 0) throw new FileError('no_rows');
  if (header.length > maxColumns) throw new FileError('too_many_columns', { max: maxColumns });

  const columns = uniqueNames(header).map((name, index) => ({
    name,
    ...detectType(rows.map((row) => row[index]), typeOptions),
  }));
  return { columns, rows };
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
