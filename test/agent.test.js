import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { afterEach, test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { createApp } from '../src/app.js';

const sample = await readFile(new URL('../public/samples/sales.csv', import.meta.url));
const bestMonth = {
  groupBy: [{ column: 'date', by: 'month' }],
  metrics: [{ op: 'sum', column: 'total' }],
  sort: { by: 'sum(total)', direction: 'desc' },
  limit: 1,
};

let server;
afterEach(() => server?.close());

const says = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
const queries = (input) => ({
  stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id: 'toolu_1', name: 'query_data', input }],
});

const usage = { input_tokens: 1, output_tokens: 1 };
const envelope = { id: 'msg_1', type: 'message', role: 'assistant', model: 'test', usage };

// Writes a reply the way the Claude API streams it, with the text in pieces of up to 5 characters.
// `failure` is an error in the middle of the reply, and `cut` ends it early.
function toStream({ failure, cut, stop_reason, content, ...message }) {
  const events = [{ type: 'message_start', message: { ...message, content: [], stop_reason: null } }];
  content.forEach((block, index) => {
    const isText = block.type === 'text';
    const deltas = isText
      ? block.text.match(/[^]{1,5}/g).map((text) => ({ type: 'text_delta', text }))
      : [{ type: 'input_json_delta', partial_json: JSON.stringify(block.input) }];
    events.push(
      { type: 'content_block_start', index, content_block: isText ? { ...block, text: '' } : { ...block, input: {} } },
      ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })),
      { type: 'content_block_stop', index },
    );
  });
  if (failure) events.push({ type: 'error', error: { type: failure, message: 'x' } });
  else if (!cut) {
    events.push(
      { type: 'message_delta', delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 1 } },
      { type: 'message_stop' },
    );
  }
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

// Runs the app with the real SDK, but with these replies instead of the Claude API.
async function start(...replies) {
  const requests = [];
  const client = new Anthropic({
    apiKey: 'test',
    maxRetries: 0,
    fetch: async (url, { body }) => {
      requests.push(JSON.parse(body));
      const { status = 200, ...reply } = replies.length > 1 ? replies.shift() : replies[0];
      if (status === 200) return new Response(toStream({ ...envelope, ...reply }), { headers: { 'Content-Type': 'text/event-stream' } });
      return Response.json({ type: 'error', error: { type: 'error', message: 'x' } }, { status });
    },
  });
  return { ...(await serve(client)), requests };
}

async function serve(client) {
  server = createApp({ client }).listen(0);
  await once(server, 'listening');

  const send = (fields = {}, options) => {
    const form = new FormData();
    form.set('file', new Blob([sample]), 'sales.csv');
    for (const [name, value] of Object.entries({ question: 'Best month?', language: 'en', ...fields })) {
      if (value === undefined) form.delete(name);
      else form.set(name, value);
    }
    return fetch(`http://localhost:${server.address().port}/api/ask`, { method: 'POST', body: form, ...options });
  };
  // Every event of a streamed answer, in order.
  const askLive = async (fields) => {
    const lines = (await (await send(fields)).text()).split('\n');
    assert.equal(lines.pop(), '');
    return lines.map((line) => JSON.parse(line));
  };
  // Only how it ended.
  const ask = async (fields) => {
    const response = await send(fields);
    const { type, ...result } = JSON.parse((await response.text()).trim().split('\n').at(-1));
    return { status: response.status, ...result };
  };
  return { ask, askLive, send };
}

const toolResult = (request) => request.messages.at(-1).content[0];

test('runs the queries the model asks for and returns them with the answer', async () => {
  const { ask, requests } = await start(queries(bestMonth), says('December 2025.'));
  const { chart, ...response } = await ask();
  assert.deepEqual(response, {
    status: 200,
    answer: 'December 2025.',
    steps: [
      {
        query: bestMonth,
        columns: ['month(date)', 'sum(total)'],
        rows: [['2025-12', 10527.95]],
        totalRows: 12,
        matchingRows: 48,
      },
    ],
  });
  assert.deepEqual(JSON.parse(toolResult(requests[1]).content[0]?.text ?? toolResult(requests[1]).content).rows, [
    ['2025-12', 10527.95],
  ]);
});

test('adds chart data with every group, even if the query only asks for the first', async () => {
  const { ask } = await start(queries(bestMonth), says('December.'));
  const { chart } = await ask();
  assert.equal(chart.type, 'line');
  assert.equal(chart.points.length, 12);
  assert.deepEqual(chart.points.at(-1), ['2025-12', 10527.95]);
});

test('describes the file without sending all of it', async () => {
  const { ask, requests } = await start(says('Hi.'));
  await ask();
  const sent = JSON.stringify(requests[0]);
  assert.match(sent, /The file has 48 rows/);
  assert.match(sent, /unit_price/);
  assert.match(sent, /2025-01-05/);
  assert.doesNotMatch(sent, /2025-12-/);
});

test('uses the cheapest model unless another one is set', async (t) => {
  const original = process.env.CLAUDE_MODEL;
  t.after(() => {
    if (original === undefined) delete process.env.CLAUDE_MODEL;
    else process.env.CLAUDE_MODEL = original;
  });
  const { ask, requests } = await start(says('Hi.'));
  delete process.env.CLAUDE_MODEL;
  await ask();
  process.env.CLAUDE_MODEL = 'claude-sonnet-5-6';
  await ask();
  assert.deepEqual(requests.map(({ model }) => model), ['claude-haiku-5-5', 'claude-sonnet-5-6']);
});

test('sends the language and the conversation so far', async () => {
  const { ask, requests } = await start(says('Hola.'));
  await ask({ language: 'es', history: JSON.stringify([{ question: 'Q1', answer: 'A1' }]) });
  const { messages } = requests[0];
  assert.deepEqual(messages.map(({ role }) => role), ['user', 'assistant', 'user']);
  assert.match(JSON.stringify(messages.at(-1)), /Best month\?.*Español/);
});

test('tells the model how to fix a wrong query, and leaves it out of the steps', async () => {
  const wrong = { metrics: [{ op: 'sum', column: 'sales' }] };
  const { ask, requests } = await start(queries(wrong), queries(bestMonth), says('December.'));
  assert.equal((await ask()).steps.length, 1);
  assert.equal(toolResult(requests[1]).is_error, true);
  assert.match(JSON.stringify(toolResult(requests[1])), /no column \\+"sales/);
});

test('survives a query that does not follow the schema', async () => {
  const { ask, requests } = await start(queries({ filters: 'all' }), says('Sorry.'));
  assert.equal((await ask()).status, 200);
  assert.equal(toolResult(requests[1]).is_error, true);
});

test('stops a model that never answers', async () => {
  const { ask, requests } = await start(queries(bestMonth));
  assert.deepEqual(await ask(), { status: 200, error: 'agent_no_answer' });
  assert.equal(requests.length, 8);
});

test('returns a code for each kind of failure', async () => {
  const cases = [
    [{ status: 401 }, 'agent_unavailable'],
    [{ status: 429 }, 'agent_busy'],
    [{ status: 529 }, 'agent_busy'],
    [{ stop_reason: 'refusal', content: [] }, 'agent_declined'],
  ];
  for (const [reply, error] of cases) {
    const { ask } = await start(reply);
    assert.deepEqual(await ask(), { status: 503, error });
    server.close();
  }
});

test('sends the query and the answer as they come', async () => {
  const { askLive } = await start(queries(bestMonth), says('December 2025.'));
  const events = await askLive();
  assert.deepEqual(events.slice(0, -1), [
    { type: 'query', query: bestMonth },
    { type: 'text', text: 'Decem' },
    { type: 'text', text: 'ber 2' },
    { type: 'text', text: '025.' },
  ]);
  const { type, answer } = events.at(-1);
  assert.deepEqual({ type, answer }, { type: 'done', answer: 'December 2025.' });
});

test('sends the start of an answer before the rest exists', async () => {
  let finish;
  const reply = toStream({ ...envelope, ...says('December.') });
  const half = reply.indexOf('event: content_block_stop');
  const client = new Anthropic({
    apiKey: 'test',
    fetch: async () => {
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(reply.slice(0, half)));
          finish = () => {
            controller.enqueue(new TextEncoder().encode(reply.slice(half)));
            controller.close();
          };
        },
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    },
  });
  const { send } = await serve(client);
  const reader = (await send()).body.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await reader.read()).value, /"Decem"/);
  finish();
  let rest = '';
  for (let part; !(part = await reader.read()).done; ) rest += part.value;
  assert.match(rest, /"type":"done","answer":"December\."/);
});

test('stops the model when the visitor leaves', async () => {
  let stopped;
  const left = new Promise((resolve) => (stopped = resolve));
  const client = new Anthropic({
    apiKey: 'test',
    fetch: async (url, { signal }) => {
      signal.addEventListener('abort', stopped);
      const body = new ReadableStream({
        start: (controller) =>
          controller.enqueue(new TextEncoder().encode(toStream({ ...envelope, ...says('December.'), cut: true }))),
      });
      return new Response(body, { headers: { 'Content-Type': 'text/event-stream' } });
    },
  });
  const { send } = await serve(client);
  const visitor = new AbortController();
  const response = await send({}, { signal: visitor.signal });
  await response.body.getReader().read();
  visitor.abort();
  await left;
});

test('discards text that comes before a query', async () => {
  const { content } = queries(bestMonth);
  const first = { stop_reason: 'tool_use', content: [{ type: 'text', text: 'Hm.' }, ...content] };
  const { askLive } = await start(first, says('Dec.'));
  const events = await askLive();
  assert.deepEqual(events.map(({ type }) => type), ['text', 'discard', 'query', 'text', 'done']);
  assert.equal(events.at(-1).answer, 'Dec.');
});

test('ends an answer that fails halfway with an error', async () => {
  const cases = [
    [{ failure: 'overloaded_error' }, 'agent_busy'],
    [{ failure: 'rate_limit_error' }, 'agent_busy'],
    [{ failure: 'api_error' }, 'agent_unavailable'],
    [{ cut: true }, 'agent_unavailable'],
    [{ stop_reason: 'max_tokens' }, 'agent_no_answer'],
    [{ stop_reason: 'refusal' }, 'agent_declined'],
  ];
  for (const [problem, error] of cases) {
    const { askLive } = await start({ ...says('Decem'), ...problem });
    assert.deepEqual(await askLive(), [{ type: 'text', text: 'Decem' }, { type: 'error', error }]);
    server.close();
  }
});

test('rejects incomplete or oversized questions without calling the model', async () => {
  const { ask, requests } = await start(says('Hi.'));
  const wrong = [
    { file: undefined },
    { question: ' ' },
    { question: 'a'.repeat(1001) },
    { language: 'xx' },
    { history: 'nope' },
    { history: '[{"question":"Q"}]' },
  ];
  for (const fields of wrong) assert.deepEqual(await ask(fields), { status: 400, error: 'bad_request' });
  assert.deepEqual(await ask({ file: new Blob(['']) }), { status: 422, error: 'file_empty', details: {} });
  assert.equal(requests.length, 0);
});
