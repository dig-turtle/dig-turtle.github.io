import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readPage } from './helpers.mjs';

const config = readFileSync(new URL('../dist/config/lodestra.json', import.meta.url), 'utf8');

test("lodestra's settings file has only settings the app knows", () => {
  const settings = JSON.parse(config);
  assert.deepEqual(Object.keys(settings), ['purchases']);
  assert.ok(['off', 'testers', 'on'].includes(settings.purchases), `purchases: ${settings.purchases}`);
});

test('the privacy policy tells of the settings file', () => {
  const html = readPage('/privacy-policy').replace(/\s+/g, ' ');
  assert.match(html, /Lodestra downloads a small settings file from this website, at most once a day/);
  assert.match(html, /GitHub/);
});
