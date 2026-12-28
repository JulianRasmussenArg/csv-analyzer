import { hasText, languages, savedLanguage, saveLanguage, setLanguage, setText } from './i18n.js';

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

// `getFile` returns the CSV as a File or Blob.
async function loadCsv(name, getFile) {
  preview.hidden = true;
  setBusy(true);
  showStatus('upload.loading', { file: name });
  try {
    const file = await getFile();
    if (file.size > maxFileSize) return showError('file_too_large');

    const response = await fetch('/api/csv/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'text/csv' },
      body: file,
    });
    const result = await response.json().catch(() => ({ error: 'unknown' }));
    if (!response.ok) return showError(result.error, result.details);

    showPreview(name, result);
    clearStatus();
  } catch (error) {
    console.error('Could not load the CSV:', error);
    showError('connection');
  } finally {
    setBusy(false);
  }
}

function showPreview(file, { columns, rowCount, preview: rows }) {
  setText(document.querySelector('#summary'), 'preview.summary', {
    file,
    rows: rowCount,
    columns: columns.length,
  });

  const cell = (tag, index, ...content) => {
    const element = document.createElement(tag);
    element.classList.toggle('number', columns[index].type === 'number');
    element.append(...content);
    return element;
  };

  document.querySelector('#columns').replaceChildren(
    ...columns.map(({ name, type }, index) => {
      const typeLabel = document.createElement('span');
      setText(typeLabel, `type.${type}`);
      const header = cell('th', index, name, typeLabel);
      header.scope = 'col';
      return header;
    }),
  );
  document.querySelector('#rows').replaceChildren(
    ...rows.map((values) => {
      const row = document.createElement('tr');
      row.append(...values.map((value, index) => cell('td', index, value)));
      return row;
    }),
  );

  previewNote.hidden = rows.length === rowCount;
  setText(previewNote, 'preview.note', { shown: rows.length });
  preview.hidden = false;
}

async function fetchSample() {
  const response = await fetch('/samples/sales.csv');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}

languageSelect.addEventListener('change', () => applyLanguage(languageSelect.value));

fileInput.addEventListener('change', () => {
  const [file] = fileInput.files;
  // Lets the same file be chosen again after fixing it.
  fileInput.value = '';
  if (file) loadCsv(file.name, () => file);
});

sampleButton.addEventListener('click', () => loadCsv('sales.csv', fetchSample));

await applyLanguage(savedLanguage());
