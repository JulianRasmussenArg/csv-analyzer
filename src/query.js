import { parseValue } from './column-types.js';

const defaultLimit = 100;
const maxLimit = 1000;

const comparisons = {
  eq: (order) => order === 0,
  neq: (order) => order !== 0,
  gt: (order) => order > 0,
  gte: (order) => order >= 0,
  lt: (order) => order < 0,
  lte: (order) => order <= 0,
};

const dateParts = {
  year: (date) => date.slice(0, 4),
  quarter: (date) => `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`,
  month: (date) => date.slice(0, 7),
  day: (date) => date.slice(0, 10),
};

// Metrics skip empty cells, and give null when there is nothing to work with.
const metrics = {
  count: (values) => values.length,
  count_distinct: (values) => new Set(values).size,
  sum: (values) => (values.length ? sum(values) : null),
  average: (values) => (values.length ? clean(sum(values) / values.length) : null),
  min: (values) => values.reduce((a, b) => (b < a ? b : a), values[0] ?? null),
  max: (values) => values.reduce((a, b) => (b > a ? b : a), values[0] ?? null),
};

const metricTypes = {
  sum: ['number'],
  average: ['number'],
  min: ['number', 'date'],
  max: ['number', 'date'],
};

// The message says how to fix the query, so that the agent can correct itself.
export class QueryError extends Error {}

/**
 * Runs a query over a parsed CSV.
 *
 * - filters: [{ column, op, value }], and a row has to pass all of them
 * - groupBy: [{ column, by }], where `by` is a date part and is optional
 * - metrics: [{ op, column }], where `column` is optional for `count`
 * - sort: { by, direction }, where `by` is a column of the result, like "sum(total)"
 * - limit: how many result rows to return
 *
 * With no groupBy or metrics, it returns the matching rows themselves.
 */
export function runQuery(table, query = {}) {
  const { filters = [], groupBy = [], metrics: requested = [], sort, limit = defaultLimit } = query;
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    throw new QueryError(`limit must be a whole number from 1 to ${maxLimit}.`);
  }

  const tests = filters.map((filter) => createFilter(table, filter));
  const matching = table.rows.filter((row) => tests.every((passes) => passes(row)));

  const result =
    groupBy.length || requested.length
      ? aggregate(table, matching, groupBy, requested)
      : {
          columns: table.columns.map(({ name }) => name),
          rows: matching.map((row) => row.map((cell, i) => parseValue(cell, table.columns[i]))),
        };

  sortRows(result, sort, groupBy.length);
  return {
    columns: result.columns,
    rows: result.rows.slice(0, limit),
    totalRows: result.rows.length,
    matchingRows: matching.length,
  };
}

function findColumn(table, name) {
  const index = table.columns.findIndex((column) => column.name === name);
  if (index === -1) {
    const names = table.columns.map((column) => `"${column.name}"`).join(', ');
    throw new QueryError(`There is no column "${name}". The columns are: ${names}.`);
  }
  const column = table.columns[index];
  return { ...column, read: (row) => parseValue(row[index], column) };
}

function pick(options, name, what) {
  if (Object.hasOwn(options, name)) return options[name];
  throw new QueryError(`Unknown ${what} "${name}". Use one of: ${Object.keys(options).join(', ')}.`);
}

function createFilter(table, { column: name, op, value }) {
  const column = findColumn(table, name);
  if (op === 'is_empty') return (row) => column.read(row) === null;
  if (op === 'not_empty') return (row) => column.read(row) !== null;
  if (op === 'contains') {
    const text = normalize(value);
    return (row) => normalize(column.read(row) ?? '').includes(text);
  }

  const passes = pick({ ...comparisons, contains: null, is_empty: null, not_empty: null }, op, 'filter');
  const compare = createComparison(column, value);
  // As with an empty cell in a spreadsheet, only "not equal" matches a missing value.
  return (row) => {
    const cell = column.read(row);
    return cell === null ? op === 'neq' : passes(compare(cell));
  };
}

function createComparison({ name, type }, value) {
  if (type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new QueryError(`Column "${name}" has numbers, so the filter value must be a number.`);
    }
    return (cell) => cell - value;
  }
  if (type === 'date') {
    if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) {
      throw new QueryError(
        `Column "${name}" has dates, so the filter value must look like 2025, 2025-01 or 2025-01-31.`,
      );
    }
    // Compares only the given part, so that "up to 2025-01" includes all of January.
    return (cell) => order(cell.slice(0, value.length), value);
  }
  const text = normalize(value);
  return (cell) => order(normalize(cell), text);
}

function aggregate(table, rows, groupBy, requested) {
  const keys = groupBy.map(({ column: name, by }) => {
    const column = findColumn(table, name);
    if (by === undefined) return { name, read: column.read };
    const part = pick(dateParts, by, 'date part');
    if (column.type !== 'date') {
      throw new QueryError(`Column "${name}" has no dates, so it can't be grouped by ${by}.`);
    }
    return {
      name: `${by}(${name})`,
      read: (row) => {
        const date = column.read(row);
        return date === null ? null : part(date);
      },
    };
  });

  const measures = (requested.length ? requested : [{ op: 'count' }]).map(({ op, column: name }) => {
    const calculate = pick(metrics, op, 'metric');
    if (name === undefined) {
      if (op !== 'count') throw new QueryError(`The metric "${op}" needs a column.`);
      return { name: 'count', calculate: (group) => group.length };
    }
    const column = findColumn(table, name);
    const types = metricTypes[op];
    if (types && !types.includes(column.type)) {
      throw new QueryError(
        `The metric "${op}" needs a ${types.join(' or ')} column, but "${name}" is ${column.type}.`,
      );
    }
    return {
      name: `${op}(${name})`,
      calculate: (group) => calculate(group.map(column.read).filter((value) => value !== null)),
    };
  });

  const groups = new Map();
  // With no groupBy there is always one group, even if no rows match.
  if (keys.length === 0) groups.set('[]', { key: [], rows });
  else {
    for (const row of rows) {
      const key = keys.map(({ read }) => read(row));
      const id = JSON.stringify(key);
      if (!groups.has(id)) groups.set(id, { key, rows: [] });
      groups.get(id).rows.push(row);
    }
  }

  return {
    columns: [...keys, ...measures].map(({ name }) => name),
    rows: [...groups.values()].map((group) => [
      ...group.key,
      ...measures.map(({ calculate }) => calculate(group.rows)),
    ]),
  };
}

// Without an explicit sort, groups are ordered by the columns they are grouped by.
function sortRows({ columns, rows }, sort, keyCount) {
  if (!sort) {
    rows.sort((a, b) => {
      for (let i = 0; i < keyCount; i++) {
        const result = compareValues(a[i], b[i], 1);
        if (result) return result;
      }
      return 0;
    });
    return;
  }

  const { by, direction = 'asc' } = sort;
  const index = columns.indexOf(by);
  if (index === -1) {
    const names = columns.map((name) => `"${name}"`).join(', ');
    throw new QueryError(`Can't sort by "${by}". The result has these columns: ${names}.`);
  }
  const sign = pick({ asc: 1, desc: -1 }, direction, 'sort direction');
  rows.sort((a, b) => compareValues(a[index], b[index], sign));
}

// Missing values go last in both directions.
function compareValues(a, b, sign) {
  if (a === null || b === null) return (a === null) - (b === null);
  return sign * order(a, b);
}

function order(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function normalize(value) {
  return String(value ?? '').trim().toLowerCase();
}

// Neumaier summation: keeps the error from piling up over many decimal values.
function sum(values) {
  let total = 0;
  let lost = 0;
  for (const value of values) {
    const next = total + value;
    lost += Math.abs(total) >= Math.abs(value) ? total - next + value : value - next + total;
    total = next;
  }
  return clean(total + lost);
}

// Removes floating point noise, such as 0.30000000000000004.
function clean(number) {
  return Number(number.toPrecision(15));
}
