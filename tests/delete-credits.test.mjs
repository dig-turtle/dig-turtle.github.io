import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allPages, readPage } from './helpers.mjs';
import { loadGoogle, run } from '../src/lib/delete-credits.ts';

const BASE = 'https://apps-ai-api-449107699037.us-west1.run.app/v1/lodestra/web-deletion';
const CLIENT = '402257119121-4g10ca671u5bst901cpmvkpbu04aij4q.apps.googleusercontent.com';
const MINUTE = 60_000;

// ---- The page as built ----

const html = readPage('/lodestra/delete-credits');
const main = html.match(/<main[\s\S]*?<\/main>/)[0];
const strip = (s) =>
  s
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,])/g, '$1')
    .trim();
const tagWithId = (id) => html.match(new RegExp(`<[a-z0-9]+\\b[^>]*\\bid="${id}"[^>]*>`))?.[0];

/** Every script a page runs: the ones in it, and our own files it loads. */
const scriptsOf = (page) =>
  [...page.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    .map(([, attrs, body]) => {
      const src = attrs.match(/src="(\/[^"]+)"/)?.[1];
      return src ? readFileSync(new URL(`../dist${src}`, import.meta.url), 'utf8') : body;
    })
    .join('\n');

test('page names the app and the company', () => {
  const h1s = [...main.matchAll(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/g)];
  assert.equal(h1s.length, 1);
  assert.equal(strip(h1s[0][2]), 'Delete your Lodestra AI credits');
  assert.equal((main.match(/text-gradient-accent/g) || []).length, 1);
  assert.match(strip(main), /Lodestra is a trip organizer for Android by Made With Pixels, LLC/);
});

test('page says what is deleted, what stays and for how long', () => {
  const text = strip(main);
  for (const part of [
    'your balance',
    'its history',
    'the ads you started',
    'any answer still kept',
    "can't be undone",
    "This page doesn't touch them",
    'up to 90 days',
    'up to 2 days',
    'about 30 days',
    'An AI company, or OpenRouter, may still hold a copy',
    'such as your email address, name, picture and account ID',
    "don't store your email address, name or picture",
    'If no Google window opens, allow pop-ups or use another browser.',
  ]) {
    assert.ok(text.includes(part), part);
  }
});

test('search engines may list the page', () => {
  assert.doesNotMatch(html, /noindex/);
  assert.match(html, /<meta name="description" content="[^"]+"/);
});

test('without JavaScript the page says so and hides the steps', () => {
  const noscript = main.match(/<noscript>([\s\S]*?)<\/noscript>/)?.[1] ?? '';
  assert.match(noscript, /needs JavaScript/);
  assert.match(noscript, /#steps\s*\{\s*display:\s*none/);
});

test('the script has its elements: a focusable heading, a status line and real buttons', () => {
  assert.ok(tagWithId('steps'));
  assert.ok(tagWithId('google-button'));
  assert.match(tagWithId('step-title'), /^<h2\b[^>]*tabindex="-1"/);
  assert.match(tagWithId('step-title'), /overflow-wrap:anywhere/);
  assert.match(tagWithId('step-message'), /role="status"/);
  assert.match(tagWithId('popup-hint'), /\bhidden\b/);
  const alone = tagWithId('alone');
  for (const part of [/^<a\b/, /\bhidden\b/, /href="\/lodestra\/delete-credits"/, /target="_blank"/]) assert.match(alone, part);
  for (const id of ['delete', 'other', 'again']) {
    assert.match(tagWithId(id), /^<button\b/, id);
    assert.match(tagWithId(id), /type="button"/, id);
    assert.match(tagWithId(id), /\bhidden\b/, id);
  }
});

test('only this page has Google sign-in, and only the policy links here', () => {
  assert.ok(scriptsOf(html).includes('https://accounts.google.com/gsi/client'));
  assert.ok(!html.includes('src="https://accounts.google.com'), 'the script waits for ours, so that a block is noticed');
  for (const file of allPages()) {
    const page = readFileSync(file, 'utf8');
    if (page === html) continue;
    assert.ok(!(page + scriptsOf(page)).includes('accounts.google.com'), file);
    assert.equal(/href="[^"]*delete-credits/.test(page), file.endsWith('/dist/privacy-policy/index.html'), file);
  }
});

test('the built script never names storage, a cookie, the address or the console', () => {
  const script = scriptsOf(html);
  assert.ok(script.includes(BASE));
  assert.ok(script.includes(CLIENT));
  for (const word of [/localStorage/, /sessionStorage/, /indexedDB/, /\.cookie\b/, /console\./, /\blocation\b/, /\bhistory\b/, /innerHTML/, /sendBeacon/, /\.prompt\(/]) {
    assert.doesNotMatch(script, word);
  }
});

// ---- The steps, with fakes for the page, Google, the server and the clock ----

const jwt = (claims) =>
  ['{"alg":"RS256"}', JSON.stringify(claims), 'signature'].map((s) => Buffer.from(s).toString('base64url')).join('.');

const settle = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

function open({ google = 'ok', server = () => undefined, framed = false } = {}) {
  const clock = { now: 1_800_000_000_000, timers: new Map(), next: 1 };
  const listeners = {};
  const doc = {
    visibilityState: 'visible',
    activeElement: null,
    title: 'page',
    addEventListener: (type, fn) => (listeners[type] = fn),
    getElementById: (id) => els[id],
  };
  const element = (id) => ({
    id,
    textContent: '',
    hidden: false,
    clientWidth: 240,
    attrs: {},
    children: 0,
    focused: 0,
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    replaceChildren() {
      this.children = 0;
    },
    focus() {
      this.focused++;
      doc.activeElement = this;
    },
    contains: (other) => other !== null && Object.values(els).includes(other),
    addEventListener(type, fn) {
      this[type] = fn;
    },
  });
  const els = {};
  for (const id of ['steps', 'step-title', 'step-message', 'google-button', 'popup-hint', 'alone', 'delete', 'other', 'again']) els[id] = element(id);
  for (const id of ['popup-hint', 'alone', 'delete', 'other', 'again']) els[id].hidden = true;

  const page = { els, doc, clock, requests: [], inits: [], renders: [], googleLoads: 0, google, server };
  const id = {
    initialize: (config) => {
      if (page.google === 'initialize throws') throw new Error('x');
      page.inits.push(config);
    },
    renderButton: (parent, options) => {
      if (page.google === 'renderButton throws') throw new Error('x');
      parent.children++;
      page.renders.push(options);
    },
  };
  let codes = 0;
  const fetch = async (url, init) => {
    page.requests.push({ url, ...init });
    const answer = page.server(url, init);
    if (answer !== undefined) return answer;
    if (url.endsWith('/challenge')) {
      codes++;
      return Response.json({ challenge_id: `code-${codes}`, nonce: `nonce-${codes}`, expires_at: '2027-01-15T08:10:00Z' });
    }
    return new Response(null, { status: 204 });
  };

  run({
    doc,
    framed,
    fetch,
    loadGoogle: async () => {
      page.googleLoads++;
      if (page.google === 'blocked') throw new Error('blocked');
      return id;
    },
    now: () => clock.now,
    setTimeout: (fn, ms) => {
      clock.timers.set(clock.next, { at: clock.now + ms, fn });
      return clock.next++;
    },
    clearTimeout: (n) => clock.timers.delete(n),
  });

  return Object.assign(page, {
    title: () => els['step-title'].textContent,
    message: () => els['step-message'].textContent,
    /** What the person can use now. */
    shown: () => ['google-button', 'delete', 'other', 'again'].filter((n) => !els[n].hidden),
    codeRequests: () => page.requests.filter((r) => r.url.endsWith('/challenge')).length,
    deletions: () => page.requests.filter((r) => r.url === BASE),
    /** A press by somebody who has seen the step. */
    async press(name) {
      clock.now += 500;
      els[name].click();
      await settle();
    },
    async signIn(claims = {}) {
      const { nonce, callback } = page.inits.at(-1);
      const proof = jwt({ email: 'ana@example.com', nonce, ...claims });
      callback({ credential: proof, select_by: 'btn' });
      await settle();
      return proof;
    },
    /** Time passes and due timers run. `asleep` is a computer that slept: the timers come late. */
    async pass(ms, { asleep = false } = {}) {
      clock.now += ms;
      if (!asleep) {
        for (const [n, timer] of [...clock.timers]) {
          if (timer.at <= clock.now && clock.timers.delete(n)) timer.fn();
        }
      }
      await settle();
    },
    async look(state) {
      doc.visibilityState = state;
      listeners.visibilitychange();
      await settle();
    },
  });
}

async function opened(options) {
  const page = open(options);
  await settle();
  return page;
}

const refuse = (status, code) => (url) =>
  url === BASE ? Response.json({ error: code, message: 'x' }, { status }) : undefined;

test('opening gets one code and shows Google\'s button with its nonce, without moving the focus', async () => {
  const page = open();
  assert.equal(page.message(), 'Getting the sign-in button ready.');
  assert.equal(page.renders.length, 0);
  await settle();

  assert.equal(page.requests.length, 1);
  const { signal, ...request } = page.requests[0];
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(request, {
    url: `${BASE}/challenge`,
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
  });

  assert.equal(page.inits.length, 1);
  const { callback, ...config } = page.inits[0];
  assert.equal(typeof callback, 'function');
  assert.deepEqual(config, {
    client_id: CLIENT,
    nonce: 'nonce-1',
    ux_mode: 'popup',
    auto_select: false,
    button_auto_select: false,
  });
  assert.deepEqual(page.renders, [
    { type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'en', width: '240' },
  ]);
  assert.deepEqual(page.shown(), ['google-button']);
  assert.equal(page.title(), 'Sign in with Google');
  assert.match(page.message(), /Signing in here deletes nothing/);
  assert.equal(page.els['step-title'].focused, 0);
});

test('signing in shows the account and sends nothing', async () => {
  const page = await opened();
  await page.signIn({ email: 'jos\u00e9.<b>x</b>@example.com' });
  assert.equal(page.title(), 'Signed in as jos\u00e9.<b>x</b>@example.com');
  assert.match(page.message(), /can't be undone/);
  assert.deepEqual(page.shown(), ['delete', 'other']);
  assert.equal(page.els['step-title'].focused, 1);
  assert.equal(page.requests.length, 1);
});

test('delete sends the proof and the code once, in the body, and says done', async () => {
  const page = await opened();
  const proof = await page.signIn();
  page.clock.now += 500;
  page.els.delete.click();
  page.els.delete.click();
  assert.equal(page.message(), 'Deleting your AI credits.');
  assert.deepEqual(page.shown(), ['delete']);
  assert.equal(page.els.delete.attrs['aria-disabled'], 'true');
  await settle();

  assert.equal(page.deletions().length, 1);
  const { signal, body, ...request } = page.deletions()[0];
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(JSON.parse(body), { google_id_token: proof, challenge_id: 'code-1' });
  assert.deepEqual(request, {
    url: BASE,
    method: 'POST',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(page.title(), 'Done');
  assert.equal(
    page.message(),
    'Any AI credits this account had are deleted. Any on your other Google accounts weren\'t touched. A few things stay for a while, as listed below. You can close this page.',
  );
  assert.deepEqual(page.shown(), ['other']);
  assert.equal(page.els['step-title'].focused, 2);

  await page.press('delete');
  assert.equal(page.requests.length, 2);
});

test('after done, another account starts with a new code', async () => {
  const page = await opened();
  await page.signIn();
  await page.press('delete');
  await page.press('other');
  assert.equal(page.codeRequests(), 2);
  assert.equal(page.inits.at(-1).nonce, 'nonce-2');
  await page.signIn();
  assert.equal(page.els.delete.attrs['aria-disabled'], 'false');
  await page.press('delete');
  assert.equal(JSON.parse(page.deletions()[1].body).challenge_id, 'code-2');
});

test('"Use another account" forgets the first and keeps the unused code', async () => {
  const page = await opened();
  await page.signIn();
  await page.press('other');
  assert.deepEqual(page.shown(), ['google-button']);
  assert.equal(page.els['google-button'].children, 1);
  await page.press('delete');
  assert.equal(page.requests.length, 1);
  const second = await page.signIn({ email: 'ben@example.com' });
  assert.equal(page.title(), 'Signed in as ben@example.com');
  await page.press('delete');
  assert.equal(JSON.parse(page.deletions()[0].body).google_id_token, second);
});

test('with AI Pro cancelled but paid for, it names the day', async () => {
  const page = await opened({
    server: (url) => (url === BASE ? Response.json({ deleted_at: '2027-02-28T12:00:00Z' }) : undefined),
  });
  await page.signIn();
  await page.press('delete');
  assert.equal(page.title(), 'Your deletion is set');
  assert.match(page.message(), /paid until February 28, 2027\. This account's AI credits, also the ones you bought, will be deleted then\./);
  assert.deepEqual(page.shown(), ['other']);
});

test('page says what to do with AI Pro, and how to get help', () => {
  const text = strip(main);
  for (const part of ["While AI Pro is set to renew, your credits can't be deleted", 'also the ones you bought', '90 days after that day', "doesn't say who bought it"]) {
    assert.ok(text.includes(part), part);
  }
  assert.ok(main.includes('href="https://play.google.com/store/account/subscriptions"'));
  assert.ok(main.includes('href="/contact/"'));
});

const NO_ANSWER = "Couldn't reach our server";
const REFUSALS = [
  ['401', refuse(401, 'unauthorized'), 'Sign in again', /^Our server didn't accept this sign-in\. It may have been too old or already used, so we can't confirm that your credits were deleted\. Start again to be sure\. Doing it twice does no harm\.$/],
  ['409', refuse(409, 'import_running'), 'An import is running', /Nothing was deleted\. Wait a few minutes/],
  ['409 with AI Pro', refuse(409, 'subscription_active'), 'Cancel AI Pro first', /set to renew\. Nothing was deleted\. Cancel it in Google Play/],
  ['409 for another reason', refuse(409, 'something_new'), 'Not available right now', /We can't confirm/],
  ['200 without a day', (url) => (url === BASE ? Response.json({ deleted_at: 'soon' }) : undefined), 'Not available right now', /We can't confirm/],
  ['503', refuse(503, 'unavailable'), 'Not available right now', /Try again later/],
  ['400', refuse(400, 'bad_request'), 'Not available right now', /Try again later/],
  ['500 without a body', (url) => (url === BASE ? new Response('', { status: 500 }) : undefined), 'Not available right now', /Try again later/],
  ['200, which the contract does not have', (url) => (url === BASE ? new Response('') : undefined), 'Not available right now', /Try again later/],
  ['no connection', (url) => (url === BASE ? Promise.reject(new TypeError('Failed to fetch')) : undefined), NO_ANSWER, /^Our server didn't answer, so we don't know if your credits were deleted\. It may be busy, or your internet connection may be down\. Start again in a minute\. Doing it twice does no harm\.$/],
];
for (const [name, server, title, message] of REFUSALS) {
  test(`deleting, ${name}: says so, and starting again takes a new code`, async () => {
    const page = await opened({ server });
    await page.signIn();
    await page.press('delete');
    assert.equal(page.title(), title);
    assert.match(page.message(), message);
    assert.deepEqual(page.shown(), ['again']);
    assert.equal(page.doc.activeElement, page.els['step-title']);

    await page.press('delete');
    assert.equal(page.deletions().length, 1, 'the old proof is gone');
    assert.equal(page.codeRequests(), 1, 'no new code before the person asks');

    page.server = () => undefined;
    await page.press('again');
    assert.deepEqual(page.shown(), ['google-button']);
    assert.equal(page.els['google-button'].children, 1);
    assert.equal(page.inits.at(-1).nonce, 'nonce-2');
    await page.signIn();
    await page.press('delete');
    assert.equal(page.title(), 'Done');
  });
}

const NO_START = [
  ['503', { server: () => Response.json({ error: 'unavailable', message: 'x' }, { status: 503 }) }, 'Not available right now', /^Try again later\.$/],
  ['an answer without a nonce', { server: () => Response.json({ challenge_id: 'x' }) }, 'Not available right now', /Try again later/],
  ['an answer that is not JSON', { server: () => new Response('<html>') }, 'Not available right now', /Try again later/],
  ['no connection', { server: () => Promise.reject(new TypeError('Failed to fetch')) }, NO_ANSWER, /^We couldn't reach our server\. It may be busy, or your internet connection may be down\. Start again in a minute\.$/],
  ['no connection for Google either', { google: 'blocked', server: () => Promise.reject(new TypeError('x')) }, NO_ANSWER, /internet/],
  ['Google\'s script blocked', { google: 'blocked' }, "Google's sign-in didn't load", /accounts\.google\.com/],
  ["Google's setup fails", { google: 'initialize throws' }, "Google's sign-in didn't load", /accounts\.google\.com/],
  ["Google's button fails", { google: 'renderButton throws' }, "Google's sign-in didn't load", /accounts\.google\.com/],
];
for (const [name, options, title, message] of NO_START) {
  test(`opening, ${name}: says so and can start again`, async () => {
    const page = await opened(options);
    assert.equal(page.title(), title);
    assert.match(page.message(), message);
    assert.deepEqual(page.shown(), ['again']);
    assert.equal(page.els['step-title'].focused, 0, 'the person did nothing yet');
    page.server = () => undefined;
    page.google = 'ok';
    await page.press('again');
    assert.deepEqual(page.shown(), ['google-button']);
    assert.equal(page.els['step-title'].focused > 0, true);
    assert.equal(page.googleLoads, 2);
  });
}

test('a server that never answers ends as one we could not reach', async () => {
  const page = await opened({
    server: (url, { signal }) =>
      url === BASE ? new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))) : undefined,
  });
  await page.signIn();
  await page.press('delete');
  await page.pass(29_000);
  assert.equal(page.message(), 'Deleting your AI credits.');
  await page.pass(1_000);
  assert.equal(page.title(), NO_ANSWER);
});

test('a proof without an address, or that can\'t be read, is refused here', async () => {
  for (const credential of [undefined, 'nonsense', jwt({ nonce: 'nonce-1' }), jwt({ email: 'ana@example.com' })]) {
    const page = await opened();
    page.inits[0].callback({ credential });
    await settle();
    assert.ok(!page.shown().includes('delete'), String(credential));
    assert.equal(page.deletions().length, 0);
  }
  const page = await opened();
  page.inits[0].callback({ credential: 'nonsense' });
  assert.equal(page.title(), 'Sign in again');
  assert.equal(page.message(), "We couldn't read Google's reply, so nothing was sent to our server. Start again.");
  assert.deepEqual(page.shown(), ['again']);
});

// ---- After a delete that arrived, or may have, no later step may deny it ----

const cutOff = (url) => (url === BASE ? Promise.reject(new TypeError('x')) : undefined);
const LATER = [
  ['no answer', (page) => (page.server = () => Promise.reject(new TypeError('x'))), NO_ANSWER],
  ['a 503', (page) => (page.server = () => new Response('', { status: 503 })), 'Not available right now'],
  ['9 minutes of waiting', () => undefined, 'Time ran out'],
];
for (const [first, server, button] of [['done', () => undefined, 'other'], ['a cut-off delete', cutOff, 'again']]) {
  for (const [name, change, title] of LATER) {
    test(`after ${first}, ${name} does not deny the delete`, async () => {
      const page = await opened({ server });
      await page.signIn();
      await page.press('delete');
      page.server = () => undefined;
      change(page);
      await page.press(button);
      if (title === 'Time ran out') await page.pass(9 * MINUTE);
      assert.equal(page.title(), title);
      assert.doesNotMatch(page.message(), /nothing was deleted/i);
    });
  }
}

test("in another site's frame nothing starts, and a link opens the page on its own", async () => {
  const page = await opened({ framed: true });
  assert.equal(page.title(), 'Open this page on its own to delete your credits');
  assert.equal(page.els.alone.hidden, false);
  assert.deepEqual([page.requests.length, page.googleLoads, page.inits.length], [0, 0, 0]);
  assert.equal(page.els['google-button'].children, 0);
  for (const id of ['popup-hint', 'delete', 'other', 'again']) assert.equal(page.els[id].hidden, true, id);
});

test('the built script starts on its own and not in a frame', async () => {
  const script = [...html.matchAll(/<script type="module" src="(\/[^"]+)"/g)]
    .map(([, src]) => readFileSync(new URL(`../dist${src}`, import.meta.url), 'utf8'))
    .join('\n');
  for (const framed of [false, true]) {
    const els = {};
    const element = () => ({ setAttribute() {}, replaceChildren() {}, addEventListener() {}, contains: () => false, focus() {} });
    const document = {
      getElementById: (id) => (els[id] ??= element()),
      createElement: element,
      head: { append() {} },
      addEventListener() {},
    };
    const requests = [];
    const window = { setTimeout: () => 1, clearTimeout() {}, fetch: (url) => (requests.push(url), new Promise(() => {})) };
    window.self = window;
    window.top = framed ? {} : window;
    new Function('window', 'document', script)(window, document);
    await settle();
    assert.deepEqual(requests, framed ? [] : [`${BASE}/challenge`], `framed: ${framed}`);
  }
});

test("the pop-up hint shows with Google's button only", async () => {
  const page = open();
  assert.equal(page.els['popup-hint'].hidden, true);
  await settle();
  assert.equal(page.els['popup-hint'].hidden, false);
  await page.signIn();
  assert.equal(page.els['popup-hint'].hidden, true);
});

test('the second half of a double press does nothing in the new step', async () => {
  const page = await opened();
  await page.signIn();
  page.clock.now += 499;
  page.els.delete.click();
  page.els.other.click();
  await settle();
  assert.deepEqual(page.shown(), ['delete', 'other']);
  assert.equal(page.deletions().length, 0);
  assert.equal(page.els.delete.attrs['aria-disabled'], 'false', 'it looks ready');
  page.clock.now += 1;
  page.els.delete.click();
  await settle();
  assert.equal(page.title(), 'Done');
  page.els.other.click();
  await settle();
  assert.equal(page.title(), 'Done');
  page.server = refuse(503, 'unavailable');
  await page.press('other');
  await page.signIn();
  await page.press('delete');
  page.els.again.click();
  await settle();
  assert.equal(page.title(), 'Not available right now');
});

test('a clock set back does not lock the buttons', async () => {
  const page = await opened();
  await page.signIn();
  page.clock.now -= 60 * MINUTE;
  page.els.delete.click();
  await settle();
  assert.equal(page.title(), 'Done');
});

test("the code's age counts from before the request", async () => {
  let answer;
  const page = open({ server: (url) => (url === BASE ? undefined : new Promise((yes) => (answer = yes))) });
  page.clock.now += 20_000;
  answer(Response.json({ challenge_id: 'slow', nonce: 'slow' }));
  await settle();
  await page.pass(9 * MINUTE - 20_001);
  assert.deepEqual(page.shown(), ['google-button']);
  await page.pass(1, { asleep: true });
  await page.look('visible');
  assert.equal(page.codeRequests(), 2, 'also when the timer is late');
  page.clock.now += 20_000;
  answer(Response.json({ challenge_id: 'slow', nonce: 'slow' }));
  await settle();
  await page.pass(9 * MINUTE - 20_000);
  assert.equal(page.title(), 'Time ran out');
});

test('a late reply from Google changes nothing while deleting, when done or after a refusal', async () => {
  const late = async (page) => {
    const look = () => [page.title(), page.message(), page.shown(), page.requests.length];
    const before = look();
    page.inits[0].callback({ credential: jwt({ email: 'ben@example.com', nonce: 'nonce-1' }) });
    await settle();
    assert.deepEqual(look(), before);
  };
  let answer;
  const page = await opened({ server: (url) => (url === BASE ? new Promise((yes) => (answer = yes)) : undefined) });
  await page.signIn();
  await page.press('delete');
  assert.equal(page.message(), 'Deleting your AI credits.');
  await late(page);
  answer(new Response(null, { status: 204 }));
  await settle();
  assert.equal(page.title(), 'Done');
  await late(page);
  const refused = await opened({ server: refuse(409, 'import_running') });
  await refused.signIn();
  await refused.press('delete');
  assert.equal(refused.title(), 'An import is running');
  await late(refused);
});

// ---- The code's 10 minutes ----

test('a forgotten tab stops: no request until the person asks', async () => {
  const page = await opened();
  await page.pass(9 * MINUTE - 1);
  assert.deepEqual(page.shown(), ['google-button']);
  await page.pass(1);
  assert.equal(page.title(), 'Time ran out');
  assert.deepEqual(page.shown(), ['again']);
  assert.equal(page.els['google-button'].children, 0);
  assert.equal(page.els['step-title'].focused, 0, 'the focus stays where the person reads');
  for (let i = 0; i < 100; i++) await page.pass(10 * MINUTE);
  assert.equal(page.requests.length, 1);
  await page.press('again');
  assert.equal(page.codeRequests(), 2);
  assert.deepEqual(page.shown(), ['google-button']);
});

test('coming back to a tab whose code is old gets a new button by itself', async () => {
  const page = await opened();
  await page.look('hidden');
  await page.pass(60 * MINUTE);
  assert.equal(page.requests.length, 1);
  await page.look('visible');
  assert.equal(page.codeRequests(), 2);
  assert.deepEqual(page.shown(), ['google-button']);
  await page.look('hidden');
  await page.look('visible');
  assert.equal(page.codeRequests(), 2, 'a fresh code is kept');
});

test('signed in for too long: the proof is dropped, unsent', async () => {
  const page = await opened();
  await page.signIn();
  await page.pass(9 * MINUTE);
  assert.equal(page.title(), 'Time ran out');
  assert.match(page.message(), /^For safety, each sign-in on this page works for about 10 minutes\. Start again to go on\.$/);
  assert.equal(page.doc.activeElement, page.els['step-title']);
  await page.press('delete');
  assert.equal(page.deletions().length, 0);
});

test('a computer that slept: an old code is never sent, though its timer is late', async () => {
  const page = await opened();
  await page.signIn();
  await page.pass(60 * MINUTE, { asleep: true });
  await page.press('delete');
  assert.equal(page.deletions().length, 0);
  assert.equal(page.title(), 'Time ran out');
});

test('a sign-in that took too long asks to sign in again, with a new code', async () => {
  const page = await opened();
  const old = page.inits[0];
  await page.look('hidden');
  await page.pass(12 * MINUTE);
  await page.look('visible');
  old.callback({ credential: jwt({ email: 'ana@example.com', nonce: 'nonce-1' }) });
  await settle();
  assert.deepEqual(page.shown(), ['google-button']);
  assert.match(page.message(), /took too long/);
  assert.equal(page.inits.at(-1).nonce, 'nonce-3');
  await page.signIn();
  assert.doesNotMatch(page.message(), /took too long/);
  assert.deepEqual(page.shown(), ['delete', 'other']);
});

test('a late sign-in that arrives while the new button is loading still says why', async () => {
  const page = await opened();
  await page.look('hidden');
  await page.pass(12 * MINUTE);
  const back = page.look('visible');
  page.inits[0].callback({ credential: jwt({ email: 'ana@example.com', nonce: 'nonce-1' }) });
  await back;
  assert.deepEqual(page.shown(), ['google-button']);
  assert.match(page.message(), /took too long/);
  assert.equal(page.codeRequests(), 2);
});

test('coming back after a sign-in ran out says why it is gone', async () => {
  for (const asleep of [false, true]) {
    const page = await opened();
    await page.signIn();
    await page.look('hidden');
    await page.pass(60 * MINUTE, { asleep });
    await page.look('visible');
    assert.deepEqual(page.shown(), ['google-button']);
    assert.match(page.message(), /took too long/);
  }
});

test('a second Google window can\'t change the account that is being deleted', async () => {
  const page = await opened();
  const first = await page.signIn();
  await page.signIn({ email: 'ben@example.com' });
  assert.equal(page.title(), 'Signed in as ana@example.com');
  await page.press('delete');
  assert.equal(JSON.parse(page.deletions()[0].body).google_id_token, first);
});

test('the timer of a used code does not disturb the result', async () => {
  const page = await opened();
  await page.signIn();
  await page.press('delete');
  await page.pass(20 * MINUTE);
  await page.look('visible');
  assert.equal(page.title(), 'Done');
  assert.equal(page.requests.length, 2);
});

// ---- Where the proof goes ----

test('no proof reaches storage, the address, a cookie, the console or the page', async (t) => {
  const seen = [];
  const spy = (name) =>
    new Proxy(function () {}, {
      get: (_, key) => (seen.push(`${name}.${String(key)}`), spy(name)),
      set: (_, key) => (seen.push(`${name}.${String(key)}=`), true),
      apply: () => (seen.push(`${name}()`), undefined),
    });
  const names = ['localStorage', 'sessionStorage', 'indexedDB', 'caches', 'history', 'location', 'console', 'cookieStore'];
  const before = names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]);
  t.after(() => {
    for (const [n, d] of before) d ? Object.defineProperty(globalThis, n, d) : delete globalThis[n];
  });
  for (const n of names) Object.defineProperty(globalThis, n, { configurable: true, get: () => (seen.push(n), spy(n)) });

  for (const server of [() => undefined, refuse(401, 'unauthorized'), (url) => (url === BASE ? Promise.reject(new TypeError('x')) : undefined)]) {
    const page = await opened({ server });
    Object.defineProperty(page.doc, 'cookie', { get: () => seen.push('cookie'), set: () => seen.push('cookie=') });
    const proof = await page.signIn();
    await page.press('delete');
    assert.ok(page.requests.every((r) => !r.url.includes(proof)));
    assert.ok(!JSON.stringify([page.els, page.doc.title]).includes(proof.split('.')[1]));
  }
  assert.deepEqual(seen, []);
});

// ---- Google's script ----

function scriptPage({ arrives }) {
  const win = {};
  const tags = [];
  const doc = {
    createElement: (name) => ({ name, removed: false, remove() { this.removed = true; } }),
    head: { append: (tag) => { tags.push(tag); queueMicrotask(() => arrives(tag, win)); } },
  };
  let late;
  const load = () => loadGoogle(doc, win, (fn, ms) => ((late = { fn, ms }), 1), () => (late = undefined));
  return { win, tags, load, late: () => late };
}

test('Google\'s script loads once and gives its sign-in', async () => {
  const id = {};
  const page = scriptPage({ arrives: (tag, win) => { win.google = { accounts: { id } }; tag.onload(); } });
  assert.equal(await page.load(), id);
  assert.equal(await page.load(), id);
  assert.equal(page.tags.length, 1);
  assert.equal(page.tags[0].src, 'https://accounts.google.com/gsi/client');
  assert.equal(page.late(), undefined);
});

test('a blocked, emptied or stuck script fails, and the next try adds it again', async () => {
  for (const arrives of [(tag) => tag.onerror(), (tag) => tag.onload()]) {
    const page = scriptPage({ arrives });
    await assert.rejects(page.load());
    await assert.rejects(page.load());
    assert.equal(page.tags.length, 2);
    assert.ok(page.tags[0].removed);
  }
  const page = scriptPage({ arrives: () => {} });
  const stuck = page.load();
  assert.equal(page.late().ms, 15_000);
  page.late().fn();
  await assert.rejects(stuck);
});
