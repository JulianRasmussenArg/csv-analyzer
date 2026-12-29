import { createChart } from './chart.js';
import { hasText, setText } from './i18n.js';
import { fillTable } from './table.js';

const chat = document.querySelector('#chat');
const messages = document.querySelector('#messages');
const status = document.querySelector('#chat-status');
const form = document.querySelector('#ask');
const questionInput = document.querySelector('#question');
const sendButton = form.querySelector('button');

const symbols = { eq: '=', neq: '≠', gt: '>', gte: '≥', lt: '<', lte: '≤' };

let file;
let history = [];
let pending;

export function startChat(newFile) {
  stopChat();
  file = newFile;
  chat.hidden = false;
}

export function stopChat() {
  pending?.abort();
  pending = undefined;
  history = [];
  messages.replaceChildren();
  questionInput.value = '';
  setBusy(false);
  showStatus();
  chat.hidden = true;
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (!question || pending) return;

  const request = new AbortController();
  pending = request;
  setBusy(true);
  showStatus('chat.thinking');
  const message = addMessage('chat.you', question);
  questionInput.value = '';

  let answer;
  let text = '';
  const showProgress = (event) => {
    if (request !== pending) return;
    if (event.type === 'text') {
      text += event.text;
      if (!text.trim()) return;
      showStatus();
      answer ??= addMessage('chat.agent', '');
      // Screen readers wait until the answer is complete.
      answer.setAttribute('aria-busy', 'true');
      answer.querySelector('p').textContent = text.trimStart();
    } else if (event.type === 'discard') {
      text = '';
      answer?.remove();
      answer = undefined;
      showStatus('chat.thinking');
    } else if (event.type === 'query') {
      showStatus('chat.running', false, { query: describeQuery(event.query) });
    }
  };

  const result = await ask(question, request.signal, showProgress);
  // Another file was opened while waiting.
  if (request !== pending) return;

  pending = undefined;
  setBusy(false);
  // An unfinished answer could be misleading, and a finished one is added again with its chart and queries.
  answer?.remove();
  if (result.error) {
    showStatus(hasText(`error.${result.error}`) ? `error.${result.error}` : 'error.agent_unavailable', true);
    // Leaves the question ready to try again.
    message.remove();
    questionInput.value = question;
  } else {
    showStatus();
    history.push({ question, answer: result.answer });
    addMessage('chat.agent', result.answer, result);
  }
  questionInput.focus();
});

// Calls `onProgress` with each event until the last one, which it returns.
async function ask(question, signal, onProgress) {
  const body = new FormData();
  body.set('file', file);
  body.set('question', question);
  body.set('history', JSON.stringify(history));
  body.set('language', document.documentElement.lang);
  try {
    const response = await fetch('/api/ask', { method: 'POST', body, signal });
    if (!response.ok) {
      const { error = 'agent_unavailable' } = await response.json().catch(() => ({}));
      return { error };
    }
    for await (const event of readEvents(response.body)) {
      if (event.type === 'done' || event.type === 'error') return event;
      onProgress(event);
    }
    throw new Error('The answer was cut off');
  } catch (error) {
    if (!signal.aborted) console.error('Could not ask the question:', error);
    return { error: 'connection' };
  }
}

// Reads one JSON event per line. A chunk can hold several lines, or only part of one.
async function* readEvents(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (rest + value).split('\n');
    rest = lines.pop();
    for (const line of lines) yield JSON.parse(line);
  }
}

function setBusy(busy) {
  questionInput.disabled = busy;
  sendButton.disabled = busy;
}

function showStatus(key, isError = false, params) {
  status.classList.toggle('error', isError);
  if (key) return setText(status, key, params);
  delete status.dataset.i18n;
  status.textContent = '';
}

function addMessage(labelKey, text, { steps = [], chart } = {}) {
  const message = document.createElement('li');
  const label = document.createElement('strong');
  setText(label, labelKey);
  const content = document.createElement('p');
  content.textContent = text;
  message.append(label, content);
  if (chart) message.append(createChart(chart));
  if (steps.length) message.append(describeSteps(steps));
  messages.append(message);
  return message;
}

function describeSteps(steps) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  setText(summary, 'chat.steps');
  details.append(summary);

  for (const { query, columns, rows, totalRows } of steps) {
    const code = document.createElement('code');
    code.textContent = describeQuery(query);

    const table = document.createElement('table');
    fillTable(table, columns.map((name) => ({ name })), rows);
    const scroll = document.createElement('div');
    scroll.className = 'table-scroll';
    scroll.tabIndex = 0;
    scroll.append(table);
    details.append(code, scroll);

    if (totalRows > rows.length) {
      const note = document.createElement('p');
      note.className = 'hint';
      setText(note, 'chat.moreRows', { shown: rows.length, total: totalRows });
      details.append(note);
    }
  }
  return details;
}

// Writes the query like SQL, which reads the same in every language.
function describeQuery({ filters = [], groupBy = [], metrics = [], sort, limit }) {
  const groups = groupBy.map(({ column, by }) => (by ? `${by}(${column})` : column));
  const values = metrics.map(({ op, column }) => (column ? `${op}(${column})` : op));
  if (groups.length && !values.length) values.push('count');

  const conditions = filters.map(({ column, op, value }) =>
    [column, symbols[op] ?? op.replaceAll('_', ' ').toUpperCase(), value].filter((part) => part !== undefined).join(' '),
  );
  return [
    `SELECT ${[...groups, ...values].join(', ') || '*'}`,
    conditions.length && `WHERE ${conditions.join(' AND ')}`,
    groups.length && `GROUP BY ${groups.join(', ')}`,
    sort && `ORDER BY ${sort.by} ${(sort.direction ?? 'asc').toUpperCase()}`,
    limit && `LIMIT ${limit}`,
  ]
    .filter(Boolean)
    .join(' ');
}
