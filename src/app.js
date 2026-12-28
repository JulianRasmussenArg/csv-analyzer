import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';

const publicDir = fileURLToPath(new URL('../public', import.meta.url));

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

  app.use('/api', (req, res) => {
    // The API returns error codes; the frontend turns them into translated text.
    res.status(404).json({ error: 'not_found' });
  });

  return app;
}
