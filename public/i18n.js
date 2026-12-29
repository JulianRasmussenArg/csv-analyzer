// To add a language, list it here and create locales/<code>.json.
export const languages = {
  en: 'English',
  es: 'Español',
};

export const defaultLanguage = 'en';

const storageKey = 'language';
let messages = {};
let latestRequest = 0;

const paramsByElement = new WeakMap();

export function hasText(key) {
  return Object.hasOwn(messages, key);
}

// Replaces {name} in the text with params.name, writing numbers the way the language does.
export function t(key, params = {}) {
  const text = messages[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (placeholder, name) => {
    const value = params[name] ?? placeholder;
    return typeof value === 'number'
      ? value.toLocaleString(document.documentElement.lang)
      : value;
  });
}

// Sets an element's text so that it follows later language changes.
export function setText(element, key, params) {
  element.dataset.i18n = key;
  paramsByElement.set(element, params);
  element.textContent = t(key, params);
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
    element.textContent = t(element.dataset.i18n, paramsByElement.get(element));
  }
  for (const attribute of ['content', 'placeholder', 'aria-label']) {
    for (const element of document.querySelectorAll(`[data-i18n-${attribute}]`)) {
      element.setAttribute(attribute, t(element.getAttribute(`data-i18n-${attribute}`)));
    }
  }
  document.dispatchEvent(new Event('languagechange'));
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
