import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createChart } from '../src/chart.js';
import { parseCsv } from '../src/csv.js';

const table = parseCsv(
  Buffer.from('date,product,total\n2025-03-01,Lamp,5\n2025-01-10,Bag,20\n2025-01-20,Lamp,10\n,Bag,1\n2025-04-01,Hat,\n'),
);
const sumBy = (groupBy, rest) => createChart(table, { groupBy, metrics: [{ op: 'sum', column: 'total' }], ...rest });

test('draws dates in order, leaving out rows without a date or a value', () => {
  assert.deepEqual(sumBy([{ column: 'date', by: 'month' }], { sort: { by: 'sum(total)', direction: 'desc' }, limit: 1 }), {
    type: 'line',
    by: 'month',
    group: 'month(date)',
    value: 'sum(total)',
    points: [['2025-01', 30], ['2025-03', 5]],
    totalRows: 4,
  });
});

test('draws categories from highest to lowest, or in the order of the query', () => {
  const byProduct = [{ column: 'product' }];
  assert.deepEqual(sumBy(byProduct).points, [['Bag', 21], ['Lamp', 15]]);
  assert.deepEqual(sumBy(byProduct, { sort: { by: 'sum(total)' }, limit: 1 }).points, [['Lamp', 15], ['Bag', 21]]);
});

test('draws the metric the query sorts by', () => {
  const metrics = [{ op: 'count' }, { op: 'sum', column: 'total' }];
  const chart = createChart(table, { groupBy: [{ column: 'product' }], metrics, sort: { by: 'sum(total)' } });
  assert.equal(chart.value, 'sum(total)');
});

test('limits the number of bars and says how many there are', () => {
  const rows = Array.from({ length: 30 }, (_, i) => `p${i},${i}`).join('\n');
  const chart = createChart(parseCsv(Buffer.from(`product,total\n${rows}`)), { groupBy: [{ column: 'product' }] });
  assert.equal(chart.points.length, 12);
  assert.equal(chart.totalRows, 30);
});

test('draws nothing when there is nothing to compare', () => {
  assert.equal(createChart(table, {}), null);
  assert.equal(sumBy([]), null);
  assert.equal(sumBy([{ column: 'date', by: 'month' }, { column: 'product' }]), null);
  assert.equal(sumBy([{ column: 'date', by: 'year' }]), null);
  const latest = createChart(table, { groupBy: [{ column: 'product' }], metrics: [{ op: 'max', column: 'date' }] });
  assert.equal(latest, null);
});
