import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseExcel } from '../src/excel.js';
import { readFile } from '../src/file.js';
import { runQuery } from '../src/query.js';
import { createWorkbook, number, row, text } from './workbook.js';

const simple = row(1, text('A1', 'a')) + row(2, number('A2', 1));
const fails = (file, code) => assert.rejects(readFile(file), (error) => error.code === code);

test('reads text, numbers, dates, formulas and errors', async () => {
  const file = createWorkbook({
    Sales: [
      row(1, ...['date', 'at', 'time', 'code', 'total', 'paid', 'formula'].map((name, index) => text(`${'ABCDEFG'[index]}1`, name))),
      row(
        2,
        number('A2', 45658, 1),
        number('B2', 45658.4305555556, 2),
        number('C2', 0.395833333333333, 3),
        text('D2', '007'),
        number('E2', 0.30000000000000004),
        '<c r="F2" t="b"><v>1</v></c>',
        '<c r="G2"><f>E2*2</f><v>0.6</v></c>',
      ),
      row(3, number('A3', 45689, 1), number('E3', 0.0000005), '<c r="G3" t="e"><f>1/0</f><v>#DIV/0!</v></c>'),
    ].join(''),
  });
  const table = await readFile(file);
  assert.equal(table.sheet, 'Sales');
  assert.deepEqual(
    table.columns.map(({ name, type }) => [name, type]),
    [['date', 'date'], ['at', 'date'], ['time', 'text'], ['code', 'text'], ['total', 'number'], ['paid', 'text'], ['formula', 'number']],
  );
  assert.deepEqual(table.rows, [
    ['2025-01-01', '2025-01-01 10:20:00', '09:30:00', '007', '0.3', 'TRUE', '0.6'],
    ['2025-02-01', '', '', '', '0.0000005', '', ''],
  ]);
  assert.deepEqual(
    runQuery(table, { groupBy: [{ column: 'date', by: 'month' }], metrics: [{ op: 'sum', column: 'formula' }] }).rows,
    [['2025-01', 0.6], ['2025-02', null]],
  );
});

test('reads the first sheet with data, without its empty rows and columns', async () => {
  const table = await readFile(
    createWorkbook({
      Cover: '',
      Data: row(3, text('B3', 'a'), text('D3', 'b')) + row(5, number('B5', 1), number('D5', 2)),
      Other: simple,
    }),
  );
  assert.equal(table.sheet, 'Data');
  assert.deepEqual(table.columns.map(({ name }) => name), ['a', 'b']);
  assert.deepEqual(table.rows, [['1', '2']]);
});

test('still reads CSV files', async () => {
  const table = await readFile(Buffer.from('a\n1'));
  assert.equal(table.sheet, undefined);
  assert.deepEqual(table.rows, [['1']]);
});

test('explains what is wrong with a workbook', async () => {
  await fails(createWorkbook({ Empty: '' }), 'file_empty');
  await fails(createWorkbook({ Header: row(1, text('A1', 'a')) }), 'no_rows');
  await fails(createWorkbook({ Sheet: simple }).subarray(0, 300), 'not_a_workbook');
  await fails(Buffer.from('PK\x03\x04\0\0', 'latin1'), 'not_a_workbook');
  await fails(Buffer.from('d0cf11e0a1b11ae10000', 'hex'), 'old_or_protected_workbook');
});

test('rejects small workbooks that expand too much, and keeps working', async () => {
  const files = [
    // Unzips to more than the limit.
    createWorkbook({ Sheet: simple }, { extra: { 'xl/extra.xml': ' '.repeat(101 * 1024 * 1024) } }),
    // Two cells, as far apart as a sheet allows.
    createWorkbook({ Sheet: row(1, number('XFD1', 1)) + row(1048576, number('A1048576', 1)) }),
  ];
  const results = [...files.map((file) => fails(file, 'workbook_too_large')), readFile(createWorkbook({ Sheet: simple }))];
  assert.deepEqual((await Promise.all(results)).at(-1).rows, [['1']]);
});

test('stops reading a workbook that takes too long', async () => {
  await assert.rejects(parseExcel(createWorkbook({ Sheet: simple }), { timeout: 1 }), { code: 'workbook_too_large' });
});
