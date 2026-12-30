import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPage } from './helpers.mjs';

test('contact page shows the company and the support email, and nobody's name', () => {
  const main = readPage('/contact').match(/<main[\s\S]*?<\/main>/)[0];
  assert.ok(main.includes('Made With Pixels, LLC'));
  assert.deepEqual([...main.matchAll(/<dt\b[^>]*>([^<]*)<\/dt>/g)].map((m) => m[1]), ['Email', 'Company']);
  assert.match(
    main,
    /<a\b[^>]*href="mailto:brillianceanimationstudios@gmail\.com"[^>]*>\s*brillianceanimationstudios@gmail\.com\s*<\/a>/,
  );
  assert.equal((main.match(/text-gradient-accent/g) || []).length, 1, 'exactly one gradient element');
});
