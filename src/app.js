import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { CsvError, parseCsv } from './csv.js';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));
const previewRows = 10;

export function createApp() {
  const app = express();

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
  app.post('/api/csv/preview', express.raw({ type: 'text/csv', limit: '5mb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw new CsvError('file_empty');
    const { columns, rows } = parseCsv(req.body);
    res.json({ columns, rowCount: rows.length, preview: rows.slice(0, previewRows) });
  });

  app.use('/api', (req, res) => {
    // The API returns error codes; the frontend turns them into translated text.
    res.status(404).json({ error: 'not_found' });
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof CsvError) {
      return res.status(422).json({ error: error.code, details: error.details });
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
