import { languages, savedLanguage, saveLanguage, setLanguage, setText } from './i18n.js';

const status = document.querySelector('#status');
const languageSelect = document.querySelector('#language');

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

async function checkServer() {
  try {
    const response = await fetch('/api/health');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    setText(status, 'status.connected');
  } catch {
    setText(status, 'status.failed');
  }
}

languageSelect.addEventListener('change', () => applyLanguage(languageSelect.value));

await applyLanguage(savedLanguage());
await checkServer();
