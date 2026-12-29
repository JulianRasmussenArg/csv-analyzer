import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createTable, FileError } from './table.js';

const readerPath = fileURLToPath(new URL('./excel-process.js', import.meta.url));
const maxMemoryMb = 224;
const defaultTimeout = 30_000;

let queue = Promise.resolve();

// A small workbook can expand to a huge one, so it is read in a process with limited memory and time.
// Workbooks are read one at a time, so that several together can't use up the server's memory.
export async function parseExcel(buffer, { timeout = defaultTimeout } = {}) {
  const reading = queue.then(() => readInProcess(buffer, timeout));
  queue = reading.catch(() => {});
  const { error, sheet, rows } = await reading;
  if (error) throw new FileError(error);
  return { ...createTable(rows), sheet };
}

function readInProcess(buffer, timeout) {
  return new Promise((resolve, reject) => {
    const reader = fork(readerPath, {
      // The API key stays out, and so does NODE_OPTIONS, which could raise the memory limit.
      env: {},
      execArgv: [`--max-old-space-size=${maxMemoryMb}`],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    // Without a result, the process ran out of memory or time.
    let result = { error: 'workbook_too_large' };
    const timer = setTimeout(() => reader.kill('SIGKILL'), timeout);

    reader.on('message', (message) => {
      result = message;
      reader.kill('SIGKILL');
    });
    reader.on('error', reject);
    // Waits for the process to end, so that the next one doesn't run at the same time.
    reader.on('close', () => {
      clearTimeout(timer);
      resolve(result);
    });
    // If the process ends before it gets the file, `close` takes care of it.
    reader.send(buffer, () => {});
  });
}
