import { runQuery } from './query.js';

const maxBars = 12;
const maxPoints = 1000;

/**
 * Turns a query that groups by one column into chart data, or null if there is nothing to compare.
 *
 * It runs the query again without its limit, so that "the best month" is shown next to the others.
 */
export function createChart(table, query) {
  const { groupBy = [], sort } = query;
  if (groupBy.length !== 1) return null;

  const { column: name, by } = groupBy[0];
  const isTime = table.columns.find((column) => column.name === name).type === 'date';
  const all = runQuery(table, { ...query, sort: undefined, limit: maxPoints });
  const [group, ...values] = all.columns;
  const value = values.includes(sort?.by) ? sort.by : values[0];
  const index = all.columns.indexOf(value);

  const { rows, totalRows } = isTime
    ? all
    : runQuery(table, { ...query, sort: sort ?? { by: value, direction: 'desc' }, limit: maxBars });
  const points = rows
    .map((row) => [row[0], row[index]])
    // Rows without a date have no place on a time axis.
    .filter(([key, number]) => typeof number === 'number' && !(isTime && key === null));
  if (points.length < 2) return null;

  return { type: isTime ? 'line' : 'bar', by: isTime ? (by ?? 'day') : undefined, group, value, points, totalRows };
}
