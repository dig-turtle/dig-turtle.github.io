import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPage } from './helpers.mjs';

const html = readPage('/privacy-policy');

const EXPECT = {
  'on-device': ['All apps'],
  ads: ['Skip The Paywall', 'EzCamel', 'Clash of Cards: War', 'Lodestra'],
  'ai-features': ['EzCamel', 'Lodestra'],
  'google-drive': ['Lodestra'],
  'place-lookups': ['Lodestra'],
};

const strip = (s) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** HTML from `<h2 id="${id}"` up to the next `<h2` (or the end of the article). */
function section(id) {
  const start = html.indexOf(`<h2 id="${id}"`);
  assert.ok(start >= 0, `no section #${id}`);
  const rest = html.slice(start + 1);
  const ends = [rest.indexOf('<h2'), rest.indexOf('</article>')].filter((i) => i >= 0);
  return html.slice(start, start + 1 + Math.min(...ends));
}

const chips = (s) => [...s.matchAll(/<(a|span)\b([^>]*\bdata-chip\b[^>]*)>([\s\S]*?)<\/\1>/g)];

test('each data-use section lists exactly the apps it applies to', () => {
  for (const [id, names] of Object.entries(EXPECT)) {
    assert.deepEqual(
      chips(section(id)).map((m) => strip(m[3])),
      names,
      id,
    );
  }
});

test('app chips link to the app pages', () => {
  const hrefs = chips(section('ads')).map((m) => m[2].match(/href="([^"]*)"/)?.[1]);
  assert.deepEqual(hrefs, ['/skip-the-paywall', '/ezcamel', '/clash-of-cards-war', '/lodestra']);
});

test('names the processors', () => {
  assert.ok(section('ads').includes('AdMob'));
  assert.ok(section('ai-features').includes('OpenRouter'));
});

test('never calls analytics anonymous', () => assert.doesNotMatch(html, /anonymous/i));

test('drive section keeps the Google API commitments', () => {
  const drive = section('google-drive');
  for (const s of ['drive.appdata', 'drive.file', 'Limited Use', 'api-services-user-data-policy', 'Sharing a Trip']) {
    assert.ok(drive.includes(s), s);
  }
});

test('drive section says what sign-in shares and where the email goes', () => {
  const text = strip(section('google-drive'));
  assert.match(text, /email address, name and account ID/);
  assert.match(text, /saves your email address with that change/);
});

test('place lookups section says what is sent and kept', () => {
  const s = strip(section('place-lookups'));
  for (const t of ['place text', 'built-in geocoding service', 'station', 'the time zone and the point', "trip's file in Google Drive", 'never look up', 'No API key']) {
    assert.ok(s.includes(t), t);
  }
});

test('shared links open on another site', () => {
  const s = section('on-device');
  assert.match(s, /Skip The Paywall and EzCamel/);
  assert.match(s, /privacy policy applies/);
});

test("AI section says what Google's proof carries and what our server stores", () => {
  const text = strip(section('ai-features'));
  assert.ok(text.includes('such as your email address, name, picture and account ID'));
  assert.ok(text.includes("doesn't store your email address, name or picture"));
});

test('deleting section names the page that works without the app, and what it sends', () => {
  const s = section('deleting-your-data');
  assert.match(s, /<a href="\/lodestra\/delete-credits">Delete your Lodestra AI credits<\/a>/);
  const text = strip(s);
  for (const t of [
    "You don't need to install Lodestra again",
    "The page sends our server Google's proof of who you are",
    'such as your email address, name, picture and account ID',
    "don't store your email address, name or picture",
    "The sign-in on the page is Google's own",
    'Deleting in the app or on the page removes your balance',
    'up to 90 days',
    'up to 2 days',
  ]) {
    assert.ok(text.includes(t), t);
  }
  assert.doesNotMatch(text, /install it again|DELETION_PAGE_ADDRESS/);
});

test('contents list links each data-use section', () => {
  const before = html.slice(0, html.indexOf('<h2 id='));
  for (const id of Object.keys(EXPECT)) assert.ok(before.includes(`href="#${id}"`), id);
});

test('one gradient title', () => {
  const main = html.match(/<main[\s\S]*?<\/main>/)[0];
  assert.equal((main.match(/text-gradient-accent/g) || []).length, 1);
});

test('backups: how long they stay, in the policy and on the deletion page', () => {
  const policy = readPage('/privacy-policy').replace(/\s+/g, ' ');
  assert.ok(policy.includes('id="backups"'));
  assert.ok(policy.includes('daily ones after 7 days, weekly ones after 14 weeks'));
  assert.ok(policy.includes('href="#backups"'));
  assert.ok(readPage('/lodestra/delete-credits').replace(/\s+/g, ' ').includes('Backups of our database stay for up to 14 weeks'));
});

test('purchases: what is kept, who takes the money, and what stays after deleting', () => {
  const ai = strip(section('ai-features'));
  for (const t of ['You pay Google Play, and we never see your card', "Google's proof of it", "bought credits don't expire", 'earned credits go back to 0']) {
    assert.ok(ai.includes(t), t);
  }
  const deleting = strip(section('deleting-your-data'));
  for (const t of ['cancel it in Google Play first', '90 days after that day', "doesn't say who bought it", 'Credits you bought are lost too']) {
    assert.ok(deleting.includes(t), t);
  }
});
