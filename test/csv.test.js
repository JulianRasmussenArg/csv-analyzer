import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectType, parseValue } from '../src/column-types.js';
import { parseCsv } from '../src/csv.js';
import { runQuery } from '../src/query.js';

const parse = (text) => parseCsv(Buffer.from(text));
const names = (csv) => csv.columns.map((column) => column.name);
const fails = (text, code, details = {}) =>
  assert.throws(() => parse(text), (error) => {
    assert.equal(error.code, code);
    assert.deepEqual(error.details, details);
    return true;
  });

test('reads columns, types and rows', () => {
  assert.deepEqual(parse('date,product,total\n2025-01-31,Lamp,24.50\n2025-02-01,Bag,39\n'), {
    columns: [
      { name: 'date', type: 'date' },
      { name: 'product', type: 'text' },
      { name: 'total', type: 'number', decimal: '.' },
    ],
    rows: [['2025-01-31', 'Lamp', '24.50'], ['2025-02-01', 'Bag', '39']],
  });
});

test('detects the delimiter, ignoring quoted text', () => {
  for (const delimiter of [',', ';', '\t', '|']) {
    assert.deepEqual(names(parse(`a${delimiter}b\n1${delimiter}2`)), ['a', 'b']);
  }
  assert.deepEqual(names(parse('"last, first, middle";age\n"Doe, Jo";30')), ['last, first, middle', 'age']);
});

test('keeps delimiters, quotes and line breaks inside quoted values', () => {
  assert.deepEqual(parse('a,b\r\n"x, ""y""\nz",1\r\n').rows, [['x, "y"\nz', '1']]);
});

test('reads the encodings spreadsheets export', () => {
  assert.deepEqual(names(parse('\ufeffaño\n1')), ['año']);
  assert.deepEqual(names(parseCsv(Buffer.from('año\n1', 'latin1'))), ['año']);
  assert.deepEqual(names(parseCsv(Buffer.from('\ufeffaño\tb\n1\t2', 'utf16le'))), ['año', 'b']);
});

test('names empty and repeated columns', () => {
  assert.deepEqual(names(parse('a,,a\n1,2,3')), ['a', 'Column 2', 'a (2)']);
});

test('skips empty rows', () => {
  assert.equal(parse('a,b\n1,2\n\n,\n3,4\n').rows.length, 2);
});

test('explains what is wrong with a file', () => {
  fails('', 'file_empty');
  fails(' \n ', 'file_empty');
  fails('a,b\n', 'no_rows');
  fails('a,b\n1,2\n1,2,3', 'inconsistent_columns', { line: 3 });
  fails(`${'a,'.repeat(200)}a\n${'1,'.repeat(200)}1`, 'too_many_columns', { max: 200 });
  fails('a,b\n"1,2', 'not_a_csv');
  fails('PK\x03\x04\0\0', 'not_a_csv');
});

test('detects column types', () => {
  const cases = [
    [['1', '-2.5', ''], { type: 'number', decimal: '.' }],
    [['1,234.56', '7'], { type: 'number', decimal: '.' }],
    [['1.234,56', '7'], { type: 'number', decimal: ',' }],
    [['$1,234.50', '-$3'], { type: 'number', decimal: '.' }],
    [['1.234'], { type: 'number', decimal: '.' }],
    [['1.234.567,8', '1,234.5'], { type: 'text' }],
    [['00123', '456'], { type: 'text' }],
    [['0.5', '0'], { type: 'number', decimal: '.' }],
    [['2025-01-31', '2025-01-31T10:00:00Z', '2025-02'], { type: 'date' }],
    [['31/12/2025', '1/2/2025'], { type: 'date', dayFirst: true }],
    [['12/31/2025', '1/2/2025'], { type: 'date', dayFirst: false }],
    [['1/2/2025'], { type: 'date', dayFirst: true, ambiguous: true }],
    [['31/12/2025', '12/31/2025'], { type: 'text' }],
    [['$5', '€5'], { type: 'text' }],
    [['2025-02-30'], { type: 'text' }],
    [['1', 'n/a', 'NA', '-'], { type: 'number', decimal: '.' }],
    [['2025-01-31', 'NULL'], { type: 'date' }],
    [['NA', 'NA'], { type: 'text' }],
    [['1', 'unknown'], { type: 'text' }],
    [['202511', '202512', '202601'], { type: 'date' }],
    [['202511', '202512'], { type: 'number', decimal: '.' }],
    [['202511', '202512', '202513'], { type: 'number', decimal: '.' }],
    [['', ''], { type: 'text' }],
  ];
  for (const [values, expected] of cases) assert.deepEqual(detectType(values), expected, values.join(' '));
  assert.deepEqual(detectType(['1.234'], { decimalCommaLikely: true }), { type: 'number', decimal: ',' });
});

test('turns cells into values', () => {
  const cases = [
    ['', { type: 'number', decimal: '.' }, null],
    ['-$1,234.50', { type: 'number', decimal: '.' }, -1234.5],
    ['€ 1.234.567,8', { type: 'number', decimal: ',' }, 1234567.8],
    ['1/2/2025', { type: 'date', dayFirst: true }, '2025-02-01'],
    ['1/2/2025', { type: 'date', dayFirst: false }, '2025-01-02'],
    ['2025-01-31 10:00', { type: 'date' }, '2025-01-31T10:00'],
    ['202512', { type: 'date' }, '2025-12'],
    ['NA', { type: 'number', decimal: ',' }, null],
    ['n/a', { type: 'date' }, null],
    ['NA', { type: 'text' }, 'NA'],
    ['00123', { type: 'text' }, '00123'],
  ];
  for (const [value, column, expected] of cases) assert.equal(parseValue(value, column), expected, value);
});

// The layout of the consumer price index file from INDEC, Argentina's statistics office. The numbers are made up.
test('reads official statistics', () => {
  const file = [
    'Descripcion;Periodo;Indice_IPC;v_m_IPC;Region',
    'Educación;202501;100;NA;Nacional',
    'Educación;202502;102,5;2,5;Nacional',
    'Educación;202503;1101,2345;-0,4;Nacional',
  ].join('\r\n');
  const table = parseCsv(Buffer.from(file, 'latin1'));
  assert.deepEqual(table.columns.map(({ type }) => type), ['text', 'date', 'number', 'number', 'text']);
  assert.deepEqual(
    runQuery(table, {
      filters: [{ column: 'Periodo', op: 'gte', value: '2025-01' }],
      groupBy: [{ column: 'Periodo', by: 'month' }],
      metrics: [{ op: 'sum', column: 'v_m_IPC' }],
    }).rows,
    [['2025-01', null], ['2025-02', 2.5], ['2025-03', -0.4]],
  );
});
