// The steps of /lodestra/delete-credits. The page hands in the browser's parts, and the tests hand in fakes.
//
// Google's proof of who somebody is lives only in `proof` below. Never log it, store it or put it in an address.

const SERVER = 'https://apps-ai-api-449107699037.us-west1.run.app/v1/lodestra/web-deletion';
const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client';
const GOOGLE_CLIENT_ID = '402257119121-4g10ca671u5bst901cpmvkpbu04aij4q.apps.googleusercontent.com';

/** The server's code lasts 10 minutes. We stop a minute early. Counted here, since a device's clock can be wrong. */
const CODE_LIFE_MS = 9 * 60_000;
const SERVER_WAIT_MS = 30_000;
const GOOGLE_WAIT_MS = 15_000;
/** The second half of a double press must not count for the step that has just appeared. */
const SETTLE_MS = 500;

type State = 'loading' | 'signIn' | 'confirm' | 'deleting' | 'done' | 'expired' | 'refused';
type Control = 'google-button' | 'delete' | 'other' | 'again';

interface Code {
  id: string;
  nonce: string;
  askedAt: number;
}

interface GoogleId {
  initialize(config: Record<string, unknown>): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
}

type SetTimer = (fn: () => void, ms: number) => number;
type ClearTimer = (timer: number) => void;

export interface Parts {
  doc: Document;
  /** In another site's frame, where that site could trick somebody into pressing. */
  framed: boolean;
  fetch: typeof fetch;
  loadGoogle: () => Promise<GoogleId>;
  now: () => number;
  setTimeout: SetTimer;
  clearTimeout: ClearTimer;
}

const SIGN_IN_TITLE = 'Sign in with Google';
const SIGN_IN = 'Use the Google account that you use for AI import in Lodestra. Signing in here deletes nothing.';

const UNREACHABLE = "Couldn't reach our server";

/**
 * Title and message for each way it can go wrong. Only `importRunning` and `subscribed` may say that nothing was deleted:
 * an earlier delete may have worked, and a browser can send one again by itself.
 */
const PROBLEMS = {
  notAccepted: [
    'Sign in again',
    "Our server didn't accept this sign-in. It may have been too old or already used, so we can't confirm that your credits were deleted. Start again to be sure. Doing it twice does no harm.",
  ],
  unreadable: ['Sign in again', "We couldn't read Google's reply, so nothing was sent to our server. Start again."],
  importRunning: [
    'An import is running',
    "Your credits can't be deleted while AI import is working. Nothing was deleted. Wait a few minutes, then start again.",
  ],
  subscribed: [
    'Cancel AI Pro first',
    'This account has AI Pro, and it is set to renew. Nothing was deleted. Cancel it in Google Play, as described below, then start again.',
  ],
  unavailable: ['Not available right now', 'Try again later.'],
  notConfirmed: [
    'Not available right now',
    "We can't confirm that your credits were deleted. Try again later. Doing it twice does no harm.",
  ],
  // A busy server's reply comes without the header that lets the page read it, so it looks like no connection.
  unreachable: [
    UNREACHABLE,
    "We couldn't reach our server. It may be busy, or your internet connection may be down. Start again in a minute.",
  ],
  noAnswer: [
    UNREACHABLE,
    "Our server didn't answer, so we don't know if your credits were deleted. It may be busy, or your internet connection may be down. Start again in a minute. Doing it twice does no harm.",
  ],
  googleBlocked: [
    "Google's sign-in didn't load",
    'This page needs it to know whose credits to delete. A content blocker or your network may be stopping it. Allow accounts.google.com or use another browser, then start again.',
  ],
} as const;

export function run({ doc, framed, fetch, loadGoogle, now, setTimeout, clearTimeout }: Parts) {
  const el = (id: string) => doc.getElementById(id)!;
  const steps = el('steps');
  const title = el('step-title');
  const message = el('step-message');
  const googleButton = el('google-button');
  const deleteButton = el('delete');

  if (framed) {
    title.textContent = 'Open this page on its own to delete your credits';
    message.textContent = "It doesn't work inside another website.";
    el('alone').hidden = false;
    return;
  }

  let state: State;
  let shownAt = 0;
  let code: Code | null = null;
  let proof: string | null = null;
  let expiry = 0;
  /** Said above the next sign-in, when an earlier one was lost. */
  let note = '';

  /**
   * Shows one step. The focus goes to its title when the person caused it, or when it would be lost with the button
   * that had it. The message is a status line, so a screen reader reads it by itself.
   */
  function show(next: State, heading: string, text: string, controls: Control[], byPerson = true) {
    const moveFocus = next !== 'deleting' && (byPerson || steps.contains(doc.activeElement));
    state = next;
    shownAt = now();
    title.textContent = heading;
    message.textContent = text;
    for (const id of ['google-button', 'delete', 'other', 'again'] as const) el(id).hidden = !controls.includes(id);
    el('popup-hint').hidden = googleButton.hidden;
    deleteButton.setAttribute('aria-disabled', String(next === 'deleting'));
    if (moveFocus) title.focus();
  }

  function drop() {
    clearTimeout(expiry);
    code = null;
    proof = null;
    googleButton.replaceChildren();
  }

  function refuse(problem: keyof typeof PROBLEMS, byPerson = true) {
    drop();
    const [heading, text] = PROBLEMS[problem];
    show('refused', heading, text, ['again'], byPerson);
  }

  const tooOld = () => code !== null && now() - code.askedAt >= CODE_LIFE_MS;

  /** Asks for nothing by itself, so a forgotten tab stays quiet. */
  function expire(byPerson = false) {
    if (state === 'confirm') note = TOO_LONG;
    drop();
    show(
      'expired',
      'Time ran out',
      'For safety, each sign-in on this page works for about 10 minutes. Start again to go on.',
      ['again'],
      byPerson,
    );
  }

  /** Both of our requests. Throws when no answer comes. */
  async function ask<T>(path: string, body: string | null, read: (reply: Response) => Promise<T>): Promise<T> {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), SERVER_WAIT_MS);
    try {
      const reply = await fetch(SERVER + path, {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: stop.signal,
        ...(body !== null && { headers: { 'content-type': 'application/json' }, body }),
      });
      return await read(reply);
    } finally {
      clearTimeout(timer);
    }
  }

  async function readCode(reply: Response) {
    if (reply.status !== 200) return null;
    const body = await reply.json().catch(() => null);
    return typeof body?.challenge_id === 'string' && typeof body.nonce === 'string'
      ? { id: body.challenge_id as string, nonce: body.nonce as string }
      : null;
  }

  /** Gets a code, gives its nonce to Google and shows Google's button. */
  async function start(byPerson: boolean) {
    drop();
    show('loading', SIGN_IN_TITLE, 'Getting the sign-in button ready.', [], byPerson);
    const askedAt = now();
    const google = loadGoogle().catch(() => null);
    let fresh;
    try {
      fresh = await ask('/challenge', null, readCode);
    } catch {
      return refuse('unreachable', byPerson);
    }
    if (!fresh) return refuse('unavailable', byPerson);
    const id = await google;
    if (!id) return refuse('googleBlocked', byPerson);

    code = { ...fresh, askedAt };
    expiry = setTimeout(onTimer, CODE_LIFE_MS - (now() - askedAt));
    showSignIn(byPerson);
    note = '';
    // Google says to call this once. Its last call counts, and a new nonce has no other way in.
    try {
      id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        nonce: code.nonce,
        callback: onSignedIn,
        ux_mode: 'popup',
        auto_select: false,
        button_auto_select: false,
      });
      id.renderButton(googleButton, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        shape: 'pill',
        text: 'signin_with',
        locale: 'en',
        width: String(Math.min(googleButton.clientWidth, 320)),
      });
    } catch {
      refuse('googleBlocked', byPerson);
    }
  }

  function showSignIn(byPerson: boolean) {
    show('signIn', SIGN_IN_TITLE, note + SIGN_IN, ['google-button'], byPerson);
  }

  function onTimer() {
    if (state === 'signIn' || state === 'confirm') expire();
  }

  function onSignedIn({ credential }: { credential?: string }) {
    const claims = readClaims(credential);
    if (state === 'signIn') {
      if (!credential || !claims) return refuse('unreadable');
      if (claims.nonce === code?.nonce && !tooOld()) {
        proof = credential;
        show(
          'confirm',
          `Signed in as ${claims.email}`,
          "This deletes this account's AI credits, also the ones you bought. It can't be undone. Your trips aren't touched.",
          ['delete', 'other'],
        );
        return;
      }
    } else if (state !== 'loading' && state !== 'expired') return;
    // From a Google window that was opened with an earlier code.
    note = TOO_LONG;
    if (state !== 'loading') void start(true);
  }

  async function onDelete() {
    if (state !== 'confirm' || !code || !proof) return;
    if (tooOld()) return expire(true);
    const body = JSON.stringify({ google_id_token: proof, challenge_id: code.id });
    drop();
    show('deleting', title.textContent!, 'Deleting your AI credits.', ['delete']);
    let answer;
    try {
      answer = await ask('', body, readDeletion);
    } catch {
      return refuse('noAnswer');
    }
    const { status, error, day } = answer;
    if (status === 401) return refuse('notAccepted');
    if (status === 409 && error === 'import_running') return refuse('importRunning');
    if (status === 409 && error === 'subscription_active') return refuse('subscribed');
    if (status === 200 && day) {
      show(
        'done',
        'Your deletion is set',
        `AI Pro is cancelled and paid until ${day}. This account's AI credits, also the ones you bought, will be deleted then. Until that day you can use them. Buying credits or AI Pro before then calls the deletion off. You can close this page.`,
        ['other'],
      );
      return;
    }
    if (status !== 204) return refuse('notConfirmed');
    show(
      'done',
      'Done',
      "Any AI credits this account had are deleted. Any on your other Google accounts weren't touched. A few things stay for a while, as listed below. You can close this page.",
      ['other'],
    );
  }

  function onOther() {
    if (state === 'done') return void start(true);
    if (state !== 'confirm') return;
    if (tooOld()) return void start(true);
    // The code hasn't been sent, so Google's button still works.
    proof = null;
    showSignIn(true);
  }

  function onPress(id: Control, act: () => void) {
    el(id).addEventListener('click', () => {
      const shownFor = now() - shownAt;
      // Below 0, the device's clock was set back.
      if (shownFor < 0 || shownFor >= SETTLE_MS) act();
    });
  }

  onPress('delete', () => void onDelete());
  onPress('other', onOther);
  onPress('again', () => {
    if (state === 'expired' || state === 'refused') void start(true);
  });
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState !== 'visible') return;
    // A device that slept runs its timers late.
    if ((state === 'signIn' || state === 'confirm') && tooOld()) expire();
    if (state === 'expired') void start(false);
  });

  void start(false);
}

const TOO_LONG = 'That took too long, so sign in once more. ';

/** What became of it: a reason for a refusal, or the day of a deletion that waits for the end of a paid month. */
async function readDeletion(reply: Response): Promise<{ status: number; error?: unknown; day?: string }> {
  const { status } = reply;
  if (status !== 200 && status !== 409) return { status };
  const body = await reply.json().catch(() => null);
  const at = new Date(typeof body?.deleted_at === 'string' ? body.deleted_at : NaN);
  const day = Number.isNaN(at.getTime()) ? undefined : at.toLocaleDateString('en-US', { dateStyle: 'long' });
  return { status, error: body?.error, day };
}

/** The email address, only to show it, and the nonce. The server checks the proof; nothing here does. */
function readClaims(credential?: string): { email: string; nonce?: string } | null {
  try {
    const payload = credential!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(payload), (char) => char.charCodeAt(0));
    const claims = JSON.parse(new TextDecoder().decode(bytes));
    return typeof claims.email === 'string' && claims.email ? claims : null;
  } catch {
    return null;
  }
}

/** Google's sign-in script, added when it isn't there yet. Fails when it is blocked, empty or stuck. */
export function loadGoogle(
  doc: Document,
  win: { google?: { accounts?: { id?: GoogleId } } },
  setTimeout: SetTimer,
  clearTimeout: ClearTimer,
): Promise<GoogleId> {
  return new Promise((resolve, reject) => {
    const ready = () => win.google?.accounts?.id;
    const already = ready();
    if (already) return resolve(already);
    const script = doc.createElement('script');
    const finish = () => {
      clearTimeout(timer);
      const id = ready();
      if (id) return resolve(id);
      script.remove();
      reject(new Error("Google's sign-in didn't load"));
    };
    const timer = setTimeout(finish, GOOGLE_WAIT_MS);
    script.src = GOOGLE_SCRIPT;
    script.async = true;
    script.onload = finish;
    script.onerror = finish;
    doc.head.append(script);
  });
}
