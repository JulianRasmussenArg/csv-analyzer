import { createApp } from './app.js';

const port = process.env.PORT || 3000;
const trustedProxies = readNumber('TRUSTED_PROXIES', 0);
const perDay = readNumber('DAILY_QUESTIONS', 200);

const server = createApp({ trustedProxies, limits: { perDay } }).listen(port, (error) => {
  if (error) {
    console.error(`Could not start the server: ${error.message}`);
    process.exit(1);
  }
  console.log(`Server ready at http://localhost:${port}`);
});

process.on('SIGTERM', () => server.close());

function readNumber(name, defaultValue) {
  const value = Number(process.env[name] || defaultValue);
  if (Number.isInteger(value) && value >= 0) return value;
  console.error(`${name} must be a whole number.`);
  process.exit(1);
}
