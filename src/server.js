import { createApp } from './app.js';

const port = process.env.PORT || 3000;

const server = createApp().listen(port, (error) => {
  if (error) {
    console.error(`Could not start the server: ${error.message}`);
    process.exit(1);
  }
  console.log(`Server ready at http://localhost:${port}`);
});

process.on('SIGTERM', () => server.close());
