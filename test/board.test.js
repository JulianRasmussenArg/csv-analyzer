import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { groupByStage, stages } from '../public/board.js';
import { defaultLanguage, languages } from '../public/i18n.js';

const publicDir = new URL('../public/', import.meta.url);

async function readJson(path) {
  return JSON.parse(await readFile(new URL(path, publicDir), 'utf8'));
}

test('groups applications by stage, with the latest news first', () => {
  const older = { stage: 'sent', updatedAt: '2026-12-01' };
  const newer = { stage: 'sent', updatedAt: '2026-12-20' };
  const offer = { stage: 'offer', updatedAt: '2026-12-10' };
  const columns = groupByStage([older, offer, newer]);

  assert.deepEqual(columns.map(({ stage }) => stage), stages);
  assert.deepEqual(columns.find(({ stage }) => stage === 'sent').applications, [newer, older]);
  assert.deepEqual(columns.find(({ stage }) => stage === 'offer').applications, [offer]);
  assert.deepEqual(columns.find(({ stage }) => stage === 'rejected').applications, []);
});

test('every stage has a name', async () => {
  const locale = await readJson(`locales/${defaultLanguage}.json`);
  for (const stage of stages) assert.ok(locale[`stage.${stage}`], stage);
});

test('every sample application has a known stage, a date and news in every language', async () => {
  for (const { company, role, stage, updatedAt, update } of await readJson('samples/applications.json')) {
    assert.ok(company && role);
    assert.ok(stages.includes(stage), company);
    assert.match(updatedAt, /^\d{4}-\d{2}-\d{2}$/, company);
    assert.deepEqual(Object.keys(update).sort(), Object.keys(languages).sort(), company);
  }
});
