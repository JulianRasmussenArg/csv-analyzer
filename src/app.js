import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { languages } from '../public/i18n.js';
import { AgentError, askAgent, createClient } from './agent.js';
import { readFile } from './file.js';
import { createQuestionLimits } from './limits.js';
import { FileError } from './table.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const previewRows = 10;
const maxQuestionLength = 1000;
const maxAnswerLength = 5000;
const maxHistory = 6;

export function createApp({ client = createClient(), trustedProxies = 0, limits } = {}) {
  const app = express();
  // How many proxies are in front of the app, so that req.ip is the visitor and not a proxy.
  app.set('trust proxy', trustedProxies);

  app.use(
    helmet({
      contentSecurityPolicy: {
        // Otherwise the page can't load its own files when opened over http on a local network.
        directives: { upgradeInsecureRequests: null },
      },
    }),
  );
  app.use(express.static(publicDir));

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // The file is only read to answer the request; it is never stored.
  app.post('/api/preview', express.raw({ type: 'application/octet-stream', limit: '5mb' }), async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new FileError('file_empty');
    const { columns, rows, sheet } = await readFile(req.body);
    res.json({ sheet, columns, rowCount: rows.length, preview: rows.slice(0, previewRows) });
  });

  // Takes a form with the file, the question and the conversation so far, so nothing has to be stored.
  const readForm = express.raw({ type: 'multipart/form-data', limit: '6mb' });
  app.post('/api/ask', createQuestionLimits(limits), readForm, async (req, res) => {
    const { file, question, history, language } = await readQuestion(req);

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    try {
      const table = await readFile(file);
      abort.signal.throwIfAborted();
      res.json(await askAgent({ client, table, question, history, language, signal: abort.signal }));
    } catch (error) {
      // Nobody is waiting for the answer anymore.
      if (!abort.signal.aborted) throw error;
    }
  });

  app.use('/api', (req, res) => {
    // The API returns error codes; the frontend turns them into translated text.
    res.status(404).json({ error: 'not_found' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof FileError) {
      return res.status(422).json({ error: error.code, details: error.details });
    }
    if (error instanceof BadRequest) return res.status(400).json({ error: 'bad_request' });
    if (error instanceof AgentError) {
      console.error(`${error.code}:`, error.cause?.message ?? 'no details');
      return res.status(503).json({ error: error.code });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: 'file_too_large' });
    }
    if (error.status >= 400 && error.status < 500) {
      return res.status(error.status).json({ error: 'bad_request' });
    }
    console.error(error);
    res.status(500).json({ error: 'internal_error' });
  });

  return app;
}

class BadRequest extends Error {}

async function readQuestion(req) {
  let form;
  try {
    const headers = { 'Content-Type': req.get('Content-Type') };
    form = await new Response(req.body, { headers }).formData();
  } catch {
    throw new BadRequest();
  }

  const file = form.get('file');
  const question = form.get('question');
  const language = form.get('language');
  if (!(file instanceof Blob) || !isText(question, maxQuestionLength)) throw new BadRequest();
  if (!Object.hasOwn(languages, language)) throw new BadRequest();
  return {
    file: Buffer.from(await file.arrayBuffer()),
    question: question.trim(),
    history: readHistory(form.get('history')),
    language: languages[language],
  };
}

function readHistory(json) {
  let history;
  try {
    history = JSON.parse(json ?? '[]');
  } catch {
    throw new BadRequest();
  }
  const valid =
    Array.isArray(history) &&
    history.every((turn) => isText(turn?.question, maxQuestionLength) && isText(turn?.answer, maxAnswerLength));
  if (!valid) throw new BadRequest();
  return history.slice(-maxHistory).map(({ question, answer }) => ({ question, answer }));
}

function isText(value, maxLength) {
  return typeof value === 'string' && value.trim() !== '' && value.length <= maxLength;
}
