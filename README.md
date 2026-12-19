# Fridgely for the web

Fridgely tells people who live alone what to eat **today**, so nothing in the fridge goes to waste.

Open it and you get one clear answer — "Hey, the spinach should go today." — with a plain reason for every suggestion and recipes that use what's about to go off. Adding food takes seconds, the shopping list warns you before you buy something you already have, and everything works offline with no account.

This is the web version of the Fridgely iOS app: the same rules, data and screens, running in any modern browser. Install it to your home screen and it opens like an app and keeps working offline.

## What's inside

- **Today** — the most urgent food first (past its date, then today, then soon), each with a one-line reason, a single-meal / meal-prep switch, and recipe suggestions ranked by how much they rescue. Filters for best match, fewest missing and uses expiring, plus any, full or small meal; small meal also suggests food you can simply eat or drink as it is.
- **Fridge** — everything you have, grouped by urgency or by place, with search, a food-group filter and relative, colour-coded dates. The "?" opens a guide to how long common foods keep in the fridge, with a link to look each one up, and room for your own entries. The floating camera button fills the kitchen in from photos: copy a prompt (it carries what Fridgely already has) into an assistant with photos of your shelves, paste the reply back, and check what's new, what changed and what wasn't seen before anything updates. Swipe right when you've used something, left when it's tossed (or right-click / long-press for the same actions); undo is always one tap away.
- **Recipes** — your whole collection, built-in recipes included, grouped by cuisine. Type a recipe in, or import one from a link, a screenshot or a tricky page by copying a prompt into Gemini, ChatGPT or Claude and pasting the reply back. Fridgely itself never calls an AI and never opens other sites; the assistant does the reading. Every recipe knows how many it serves (and, optionally, rough calories and protein per serving), and amounts are scaled to one serving or your meal-prep count. Fridgely keeps only the ingredients; the method stays with whoever wrote it.
- **Shop** — a list grouped by aisle with how much you want of each thing ("2 lemons" works as typed), a warning about food already at home, nudges toward sensible amounts for one person, suggestions for what you've recently used up, a large one-handed shop mode that keeps the screen on, and one step to put bought items away with estimated dates.
- **Receipts** — after a shop, copy a prompt (it carries your current list) into an assistant with your receipt or order screenshot and paste the reply back: list items you bought come off the list (or keep what's still wanted), extras go straight into the kitchen, with amounts and prices.
- **Add food** — type and press return, or tap a quick pick (your recent foods first, then common groceries).
- **Settings** — pantry staples, restoring built-in recipes, a quiet used-and-tossed summary, CSV export, sample food and Dropbox sync.

Suggestions come from simple, visible rules over bundled data — no generative AI, no tracking, no account. Your kitchen is saved in this browser's local storage, and leaves the device only if you turn on sync with your own Dropbox. Shelf-life figures are conservative estimates, and the app says so.

The design follows the iOS app: grouped lists on a warm cream canvas, sage green accents, apricot, clay and berry for soon, today and past date, emoji food and dish icons, and dark mode and increased-contrast variants. Phones get a floating glass tab bar whose selection springs from tab to tab, glass toolbar buttons that stay put while the page scrolls under a soft edge, a small title that replaces the large one, and sheets you can pull down to close. Wide screens get a sidebar.

## On your iPhone

Open the site in Safari, tap **Share**, then **Add to Home Screen** (keep **Open as Web App** on). Fridgely then opens full screen from its own icon, with the status bar in the app's colours, a launch screen that matches the canvas in light and dark mode, and no browser bars. It keeps working offline. On Android, Chrome offers **Install app** from its menu.

The Home Screen app keeps its own copy of your kitchen, separate from Safari's.

## Sync with Dropbox

Settings › Dropbox keeps the kitchen the same on every device, with no Fridgely account or server. Tap **Open Dropbox**, allow Fridgely, and paste the code Dropbox shows back into the app; each device does this once and then stays connected. Fridgely keeps one file, `Fridgely/kitchen.json`, in its own folder in your Dropbox and syncs it whenever the app is open: when it opens or comes back to the front, shortly after any change, when the device comes back online, and every few minutes. Food, the shopping list, recipes, the fridge guide, the used-and-tossed history and the main settings sync; the rest stays per device.

Devices are merged record by record: the newer version of each record wins (on a tie, the version already in Dropbox), and something deleted on one device is deleted everywhere. Two devices saving at once never overwrite each other; the second one merges again and retries. A device joining with food of its own asks whether to combine the two kitchens or use the one in Dropbox.

The Dropbox app it uses is set up in the [Dropbox App Console](https://www.dropbox.com/developers/apps): its **Permissions** need `files.metadata.read`, `files.content.read` and `files.content.write` (press **Submit** after ticking them, then connect again on each device), and **Allow public clients (Implicit Grant & PKCE)** stays on. No redirect URI is needed, and the app secret is never used; only the app key is in the code (`src/app/sync/dropbox.ts`, or `VITE_DROPBOX_APP_KEY` at build time to use another app).

## Differences from the iOS app

- **No reading recipe pages.** The iOS app can read a recipe link directly; the web version always goes through the assistant prompt instead, so it never fetches other sites.
- **No daily notification.** Browsers can't schedule a local reminder without a server, so the evening note isn't offered.

## Project layout

| Path | What it is |
|---|---|
| `src/core/` | All the logic, with no UI: food catalog and ingredient matching, expiry math, ranking, recipe scoring, meal-prep filtering, quantity scaling, shopping advice and the assistant prompt formats. Fully unit-tested. |
| `src/core/resources/` | Human-editable data: shelf life (with each food's emoji), starter recipes, dish icons, synonyms, staples and quick picks, the icon library, the fridge guide and the text-cleaning lexicon. |
| `src/app/` | The React app: records and storage (`model/`), Dropbox sync (`sync/`), design system and wording (`design/`), and one folder per screen (`features/`). |
| `e2e/` | End-to-end tests of the everyday flows. |
| `public/` | Icons, launch images, the web app manifest and the offline service worker. |
| `scripts/` | `launch-images.mjs` writes the iPhone launch images and prints their tags for `index.html`. |

## Building and testing

Requires Node.js 20 or later.

```bash
npm install
npm run dev          # local server at http://localhost:5173
npm test             # unit tests (Vitest)
npm run typecheck    # TypeScript
npm run build        # production build in dist/
npm run test:e2e     # end-to-end tests (Playwright; run `npx playwright install chromium` once first)
```

To try the app quickly, tap **Explore with sample food** on the first screen.

`dist/` is a static site: serve it from any web host. The service worker that makes it work offline is registered only in production builds.

### Deploying to Vercel

Import the repository in Vercel; `vercel.json` sets the build (`npm run build`, output `dist/`) and the headers: built files are cached for a year (their names change with every build), while the service worker and page are always checked for updates, so a new deployment reaches an installed app on its next launch.

### Editing the bundled data

The JSON files are meant to be edited by hand. After any change run `npm test`: the bundled-data tests check that names don't collide, that risky foods keep conservative estimates, that every starter-recipe ingredient maps to a known food, and that every icon is a single emoji.
