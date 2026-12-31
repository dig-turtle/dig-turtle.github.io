# CLAUDE.md

Astro 5 + Tailwind v4 static site for apps.madewithpixels.xyz (Made With Pixels, LLC), deployed to GitHub Pages.

## UI

- Follow `DESIGN.md` for all UI work: tokens, components, the neon rules and the Do's and Don'ts.
- Use the semantic token utilities from `src/styles/global.css` (`bg-canvas`, `bg-surface`, `text-ink`, `text-body`, `text-mute`, `border-hairline`, `bg-primary`, `text-gradient-accent`, `ring-accent`, `glow-from`, `glow-to`), not Tailwind's stock palette (`gray-*`, `purple-*`, …) or hard-coded hex values.
- Reuse the shared layouts and components in `src/layouts/` and `src/components/`.

## App settings files

- `public/config/<app>.json` or `<app>.v1.json` switches features in an app that is already installed. The address must not change. It is public: never a secret, a person's id or an email in it.
- `lodestra.json`: `purchases` is `off`, `testers` (only phones with the hidden switch on) or `on`. A merge reaches phones within about a day. To stop sales at once, switch the products off in Play Console.
- `skip-the-paywall.v1.json`: every release build of Skip The Paywall reads it each time it is opened. A merge reaches phones at their next open or the one after. The app bundles the same content in `app/src/main/assets/skip-the-paywall.json` (repo `skip-the-paywall`): change both together. The format and the how-to are in that repo's `PAYWALL_SERVICE_CONFIGURATION.md`. A breaking change of the format gets a new `.v2.json`, and the v1 file stays.
- `skip-the-paywall.debug.json`: only debug builds read it, and no test checks it. Try a change there first; it may be broken on purpose.

## Commands

- `npm run dev` — dev server on http://localhost:4321
- `npm test` — builds the site, then runs `node --test` over `tests/**/*.test.mjs`

No new dependencies without asking; tests use `node:test` and `node:fs` only.
