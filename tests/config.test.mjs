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

test("skip the paywall's v1 file is one the app accepts", () => {
  const file = JSON.parse(readFileSync(new URL('../dist/config/skip-the-paywall.v1.json', import.meta.url), 'utf8'));
  assert.equal(file.version, 1);

  assert.equal(Object.prototype.toString.call(file.services), '[object Object]', 'services is not an object');
  const services = Object.entries(file.services);
  assert.ok(services.length > 0, 'no services');
  for (const [id, service] of services) {
    for (const field of ['name', 'url_pattern', 'subtext']) assert.equal(typeof service[field], 'string', `${id}.${field}`);
    assert.ok(Number.isInteger(service.order), `${id}.order`);
    for (const field of ['strengths', 'weaknesses']) assert.ok(['string', 'undefined'].includes(typeof service[field]), `${id}.${field}`);
    assert.ok(['boolean', 'undefined'].includes(typeof service.encode_url), `${id}.encode_url`);
    assert.ok(service.url_pattern.startsWith('https://'), `${id} isn't https`);
    assert.equal(service.url_pattern.split('<url>').length, 2, `${id} needs <url> exactly once`);
  }

  assert.ok(Array.isArray(file.retired) && file.retired.every((id) => typeof id === 'string'), 'retired');
  assert.equal(typeof file.defaults.service, 'string', 'defaults.service');
  assert.ok(Object.hasOwn(file.services, file.defaults.service), 'the default is not a listed service');
  assert.ok(!file.retired.includes(file.defaults.service), 'the default is retired');
});

test("the privacy policy tells of skip the paywall's settings file", () => {
  const html = readPage('/privacy-policy').replace(/\s+/g, ' ');
  assert.match(html, /Skip The Paywall downloads a small settings file from this website each time you open it/);
});
