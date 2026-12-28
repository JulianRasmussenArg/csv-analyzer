import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { defaultLanguage, languages } from '../public/i18n.js';

const publicDir = new URL('../public/', import.meta.url);

async function readLocale(code) {
  return JSON.parse(await readFile(new URL(`locales/${code}.json`, publicDir), 'utf8'));
}

test('every listed language has a locale file, and the other way around', async () => {
  const files = await readdir(new URL('locales/', publicDir));
  assert.deepEqual(files.sort(), Object.keys(languages).map((code) => `${code}.json`).sort());
});

test('every locale has the same keys, with no empty text', async () => {
  const expected = Object.keys(await readLocale(defaultLanguage)).sort();
  for (const code of Object.keys(languages)) {
    const locale = await readLocale(code);
    assert.deepEqual(Object.keys(locale).sort(), expected, code);
    for (const [key, text] of Object.entries(locale)) assert.ok(text.trim(), `${code}: ${key}`);
  }
});

test('every translation uses the same placeholders', async () => {
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  const expected = await readLocale(defaultLanguage);
  for (const code of Object.keys(languages)) {
    for (const [key, text] of Object.entries(await readLocale(code))) {
      assert.deepEqual(placeholders(text), placeholders(expected[key]), `${code}: ${key}`);
    }
  }
});

test('the text in index.html matches the default language', async () => {
  const html = await readFile(new URL('index.html', publicDir), 'utf8');
  const locale = await readLocale(defaultLanguage);
  const texts = [...html.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]*)</g)];
  assert.ok(texts.length > 0);
  for (const [, key, text] of texts) assert.equal(text, locale[key], key);

  const placeholder = /placeholder="([^"]+)"\s+data-i18n-placeholder="([^"]+)"/.exec(html);
  assert.equal(placeholder[1], locale[placeholder[2]]);
});
