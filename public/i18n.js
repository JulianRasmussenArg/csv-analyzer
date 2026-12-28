// To add a language, list it here and create locales/<code>.json.
export const languages = {
  en: 'English',
  es: 'Español',
};

export const defaultLanguage = 'en';

const storageKey = 'language';
let messages = {};
let latestRequest = 0;

export function t(key) {
  return messages[key] ?? key;
}

// Sets an element's text so that it follows later language changes.
export function setText(element, key) {
  element.dataset.i18n = key;
  if (key in messages) element.textContent = messages[key];
}

export async function setLanguage(language) {
  const request = ++latestRequest;
  const response = await fetch(`/locales/${language}.json`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const loaded = await response.json();
  // A newer choice was made while this one was loading.
  if (request !== latestRequest) return;

  messages = loaded;
  document.documentElement.lang = language;
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const element of document.querySelectorAll('[data-i18n-content]')) {
    element.setAttribute('content', t(element.dataset.i18nContent));
  }
}

export function savedLanguage() {
  try {
    const language = localStorage.getItem(storageKey);
    return Object.hasOwn(languages, language) ? language : defaultLanguage;
  } catch {
    return defaultLanguage;
  }
}

export function saveLanguage(language) {
  try {
    localStorage.setItem(storageKey, language);
  } catch {
    // Storage can be blocked; the choice then lasts until the page is reloaded.
  }
}
