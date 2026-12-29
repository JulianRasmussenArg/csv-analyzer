import { startBoard } from './board.js';
import { startChat, stopChat } from './chat.js';
import { hasText, languages, savedLanguage, saveLanguage, setLanguage, setText } from './i18n.js';
import { fillTable } from './table.js';

const maxFileSize = 5 * 1024 * 1024;

const languageSelect = document.querySelector('#language');
const fileInput = document.querySelector('#file');
const sampleButton = document.querySelector('#sample');
const status = document.querySelector('#status');
const preview = document.querySelector('#preview');
const previewNote = document.querySelector('#preview-note');

for (const [code, name] of Object.entries(languages)) {
  const option = new Option(name, code);
  option.lang = code;
  languageSelect.add(option);
}

async function applyLanguage(language) {
  try {
    await setLanguage(language);
    saveLanguage(language);
  } catch (error) {
    console.error(`Could not load language "${language}":`, error);
  }
  languageSelect.value = document.documentElement.lang;
}

function showStatus(key, params) {
  status.classList.remove('error');
  setText(status, key, params);
}

function showError(code, details) {
  const key = `error.${code}`;
  status.classList.add('error');
  setText(status, hasText(key) ? key : 'error.unknown', details);
}

function clearStatus() {
  delete status.dataset.i18n;
  status.textContent = '';
}

function setBusy(busy) {
  fileInput.disabled = busy;
  sampleButton.disabled = busy;
}

// `getFile` returns the CSV or Excel file as a File or Blob.
async function loadFile(name, getFile) {
  preview.hidden = true;
  stopChat();
  setBusy(true);
  showStatus('upload.loading', { file: name });
  try {
    const source = await getFile();
    if (source.size > maxFileSize) return showError('file_too_large');
    // Keeps a copy, because the browser can't read a file again once it changes on disk.
    const file = new Blob([await source.arrayBuffer()]);

    const response = await fetch('/api/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const result = await response.json().catch(() => ({ error: 'unknown' }));
    if (!response.ok) return showError(result.error, result.details);

    showPreview(name, result);
    startChat(file);
    clearStatus();
  } catch (error) {
    console.error('Could not load the file:', error);
    showError('connection');
  } finally {
    setBusy(false);
  }
}

function showPreview(file, { sheet, columns, rowCount, preview: rows }) {
  setText(document.querySelector('#summary'), sheet === undefined ? 'preview.summary' : 'preview.sheetSummary', {
    file,
    sheet,
    rows: rowCount,
    columns: columns.length,
  });

  fillTable(document.querySelector('#preview-table'), columns, rows);
  previewNote.hidden = rows.length === rowCount;
  setText(previewNote, 'preview.note', { shown: rows.length });
  preview.hidden = false;
}

async function fetchSample() {
  const response = await fetch('/samples/sales.csv');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}

// The section is in the address, so it can be linked and the back button works.
function showSection() {
  const section = location.hash === '#applications' ? 'applications' : 'files';
  for (const link of document.querySelectorAll('nav a')) {
    const current = link.hash === `#${section}`;
    if (current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    document.querySelector(`${link.hash}-view`).hidden = !current;
  }
}

window.addEventListener('hashchange', showSection);
showSection();

languageSelect.addEventListener('change', () => applyLanguage(languageSelect.value));

fileInput.addEventListener('change', () => {
  const [file] = fileInput.files;
  // Lets the same file be chosen again after fixing it.
  fileInput.value = '';
  if (file) loadFile(file.name, () => file);
});

sampleButton.addEventListener('click', () => loadFile('sales.csv', fetchSample));

await applyLanguage(savedLanguage());
await startBoard();
