import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { parseCsv } from '../src/csv.js';
import { QueryError, runQuery } from '../src/query.js';

const table = parseCsv(
  Buffer.from(
    [
      'date;product;region;total',
      '05/01/2025;Lamp;North;0,1',
      '31/01/2025;Bag;South;0,2',
      '10/02/2025;lamp;;10',
      '15/04/2025;Bag;North;',
      ';Bag;South;1.000,5',
    ].join('\n'),
  ),
);
const rows = (query) => runQuery(table, query).rows;
const count = (...filters) => rows({ filters, metrics: [{ op: 'count' }] })[0][0];
const fails = (query, message) =>
  assert.throws(() => runQuery(table, query), (error) => {
    assert.ok(error instanceof QueryError);
    assert.match(error.message, message);
    return true;
  });

test('finds the month with the most sales in the sample file', async () => {
  const file = await readFile(new URL('../public/samples/sales.csv', import.meta.url));

  // Works out the same answer in whole cents, without the code under test.
  const cents = {};
  for (const line of file.toString().trim().split('\n').slice(1)) {
    const cells = line.split(',');
    const month = cells[0].slice(0, 7);
    cents[month] = (cents[month] ?? 0) + Math.round(Number(cells[5]) * 100);
  }
  const [month, most] = Object.entries(cents).sort((a, b) => b[1] - a[1])[0];

  assert.deepEqual(
    runQuery(parseCsv(file), {
      groupBy: [{ column: 'date', by: 'month' }],
      metrics: [{ op: 'sum', column: 'total' }],
      sort: { by: 'sum(total)', direction: 'desc' },
      limit: 1,
    }),
    { columns: ['month(date)', 'sum(total)'], rows: [[month, most / 100]], totalRows: 12, matchingRows: 48 },
  );
});

test('calculates every metric, skipping empty cells', () => {
  const result = runQuery(table, {
    metrics: [
      { op: 'count' },
      { op: 'count', column: 'total' },
      { op: 'count_distinct', column: 'region' },
      { op: 'sum', column: 'total' },
      { op: 'average', column: 'total' },
      { op: 'min', column: 'total' },
      { op: 'max', column: 'date' },
    ],
  });
  assert.deepEqual(result.columns.slice(0, 4), ['count', 'count(total)', 'count_distinct(region)', 'sum(total)']);
  assert.deepEqual(result.rows, [[5, 4, 2, 1010.8, 252.7, 0.1, '2025-04-15']]);
});

test('adds decimals without floating point noise', () => {
  const total = { metrics: [{ op: 'sum', column: 'total' }] };
  assert.deepEqual(rows({ ...total, filters: [{ column: 'total', op: 'lt', value: 1 }] }), [[0.3]]);
  const many = { columns: [{ name: 'total', type: 'number', decimal: '.' }], rows: Array(100_000).fill(['0.1']) };
  assert.deepEqual(runQuery(many, total).rows, [[10_000]]);
});

test('gives null, not zero, when there is nothing to add up', () => {
  const filters = [{ column: 'product', op: 'eq', value: 'Chair' }];
  const all = ['count', 'sum', 'average', 'min', 'max'].map((op) => ({ op, column: 'total' }));
  assert.deepEqual(rows({ filters, metrics: all }), [[0, null, null, null, null]]);
  assert.deepEqual(rows({ filters, groupBy: [{ column: 'region' }] }), []);
});

test('filters numbers, text and dates', () => {
  assert.equal(count({ column: 'total', op: 'gte', value: 10 }), 2);
  assert.equal(count({ column: 'product', op: 'eq', value: 'LAMP' }), 2);
  assert.equal(count({ column: 'product', op: 'contains', value: 'a' }), 5);
  assert.equal(count({ column: 'region', op: 'is_empty' }), 1);
  assert.equal(count({ column: 'region', op: 'not_empty' }), 4);
  assert.equal(count({ column: 'region', op: 'neq', value: 'North' }), 3);
  assert.equal(count({ column: 'date', op: 'eq', value: '2025' }), 4);
  assert.equal(count({ column: 'date', op: 'lte', value: '2025-01' }), 2);
  assert.equal(count({ column: 'date', op: 'gt', value: '2025-01' }), 2);
  assert.equal(
    count({ column: 'date', op: 'gte', value: '2025-01-31' }, { column: 'product', op: 'eq', value: 'Bag' }),
    2,
  );
});

test('groups by several columns and by date parts, with missing values last', () => {
  assert.deepEqual(rows({ groupBy: [{ column: 'date', by: 'quarter' }] }), [
    ['2025-Q1', 3],
    ['2025-Q2', 1],
    [null, 1],
  ]);
  assert.deepEqual(rows({ groupBy: [{ column: 'region' }, { column: 'product' }] }), [
    ['North', 'Bag', 1],
    ['North', 'Lamp', 1],
    ['South', 'Bag', 2],
    [null, 'lamp', 1],
  ]);
});

test('returns sorted rows when there is nothing to calculate', () => {
  const result = runQuery(table, { sort: { by: 'total', direction: 'desc' }, limit: 2 });
  assert.deepEqual(result.rows, [
    [null, 'Bag', 'South', 1000.5],
    ['2025-02-10', 'lamp', null, 10],
  ]);
  assert.equal(result.totalRows, 5);
  assert.equal(rows({ sort: { by: 'total', direction: 'desc' } }).at(-1)[3], null);
});

test('explains how to fix a wrong query', () => {
  fails({ metrics: [{ op: 'sum', column: 'price' }] }, /no column "price".*"total"/);
  fails({ metrics: [{ op: 'sum', column: 'product' }] }, /needs a number column/);
  fails({ metrics: [{ op: 'sum' }] }, /needs a column/);
  fails({ metrics: [{ op: 'median', column: 'total' }] }, /Unknown metric "median"/);
  fails({ filters: [{ column: 'total', op: 'like', value: 1 }] }, /Unknown filter "like"/);
  fails({ filters: [{ column: 'total', op: 'gt', value: '10' }] }, /must be a number/);
  fails({ filters: [{ column: 'date', op: 'gt', value: '31/01/2025' }] }, /must look like/);
  fails({ groupBy: [{ column: 'product', by: 'month' }] }, /has no dates/);
  fails({ groupBy: [{ column: 'date', by: 'week' }] }, /Unknown date part "week"/);
  fails({ sort: { by: 'sum(total)' } }, /Can't sort by "sum\(total\)"/);
  fails({ sort: { by: 'total', direction: 'down' } }, /Unknown sort direction/);
  fails({ limit: 0 }, /limit must be/);
});
