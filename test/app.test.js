import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { createWorkbook, number, row, text } from './workbook.js';

let server;
let baseUrl;

before(async () => {
  server = createApp().listen(0);
  await once(server, 'listening');
  baseUrl = `http://localhost:${server.address().port}`;
});

after(() => server.close());

test('GET /api/health returns ok', async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('GET / serves the page', async () => {
  const response = await fetch(`${baseUrl}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.match(await response.text(), /<h1>csv-analyzer<\/h1>/);
});

test('an unknown API route returns a 404 error code', async () => {
  const response = await fetch(`${baseUrl}/api/does-not-exist`);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: 'not_found' });
});

function preview(body) {
  return fetch(`${baseUrl}/api/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body,
  });
}

test('the sample file can be previewed', async () => {
  const sample = await fetch(`${baseUrl}/samples/sales.csv`);
  const response = await preview(await sample.arrayBuffer());
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.rowCount, 48);
  assert.equal(result.preview.length, 10);
  assert.deepEqual(result.columns.map(({ type }) => type), ['date', 'text', 'text', 'number', 'number', 'number']);
});

test('an Excel file can be previewed', async () => {
  const response = await preview(createWorkbook({ Sales: row(1, text('A1', 'total')) + row(2, number('A2', 5)) }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    sheet: 'Sales',
    columns: [{ name: 'total', type: 'number', decimal: '.' }],
    rowCount: 1,
    preview: [['5']],
  });
});

test('a file with errors returns a code and its details', async () => {
  const response = await preview('a,b\n1');
  assert.equal(response.status, 422);
  assert.deepEqual(await response.json(), { error: 'inconsistent_columns', details: { line: 2 } });
});

test('an empty file returns an error code', async () => {
  const response = await preview('');
  assert.equal(response.status, 422);
  assert.equal((await response.json()).error, 'file_empty');
});

test('a file over the limit returns an error code', async () => {
  const response = await preview('a'.repeat(5 * 1024 * 1024 + 1));
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: 'file_too_large' });
});
