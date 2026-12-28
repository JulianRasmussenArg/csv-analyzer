import assert from 'node:assert/strict';
import { once } from 'node:events';
import { afterEach, test } from 'node:test';
import { createApp } from '../src/app.js';

let server;
afterEach(() => server?.close());

// Asks without a file, so that a question that gets past the limits returns 400.
async function start(options) {
  server = createApp(options).listen(0);
  await once(server, 'listening');
  return async (visitor) => {
    const response = await fetch(`http://localhost:${server.address().port}/api/ask`, {
      method: 'POST',
      headers: { 'X-Forwarded-For': visitor },
    });
    return `${response.status} ${(await response.json()).error}`;
  };
}

test('limits each visitor separately', async () => {
  const ask = await start({ trustedProxies: 1, limits: { perVisitor: 2 } });
  assert.equal(await ask('1.1.1.1'), '400 bad_request');
  assert.equal(await ask('1.1.1.1'), '400 bad_request');
  assert.equal(await ask('1.1.1.1'), '429 too_many_questions');
  assert.equal(await ask('2.2.2.2'), '400 bad_request');
});

test('does not let a visitor pretend to be another one', async () => {
  const ask = await start({ trustedProxies: 1, limits: { perVisitor: 1 } });
  await ask('9.9.9.1, 1.1.1.1');
  assert.equal(await ask('9.9.9.2, 1.1.1.1'), '429 too_many_questions');
});

test('limits the whole site', async () => {
  const ask = await start({ trustedProxies: 1, limits: { perDay: 2 } });
  await ask('1.1.1.1');
  await ask('2.2.2.2');
  assert.equal(await ask('3.3.3.3'), '429 daily_limit');
});
