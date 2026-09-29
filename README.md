# Tally — Score Keeper

A simple, mobile-first score keeper for card games, board games and trivia nights.
It's a static web app with no build step and no server, and all data stays in the browser.
It installs to a phone's home screen and works offline.

## Features

- **Setup:** pick how many teams (1–20) and name them. You can also give the game a name, choose whether the highest or lowest score wins, set a target score, pick quick-add button values, and turn on a dealer marker.
- **Score as you go:** tap any cell and enter a team's score the moment their turn ends, with no need to wait for the whole round.
  - **Quick buttons** (+1 / +5 / +10 / +25 by default) add to the cell, so tapping +5 twice gives 10. The **−** key flips them to subtract.
  - The **number pad** types values directly. Selecting a cell and typing replaces its value. **±** makes the value negative, and **⌫** deletes the last digit.
  - **Next** moves to the next team, then on to a new round. Rounds never run out.
- **Rolling totals:** a pinned totals row shows each team's running total, including the round in progress. The leader is highlighted and every team gets a rank badge. Each cell also shows the running total up to that round.
- **Round status:** a dot marks a round that's only partly entered. Tap a round number to insert a round above it, clear it or delete it.
- **Reorder teams:** use drag handles or arrows under **Teams & order** (or tap a team's name). Scores stay with their team. You can add a late team (earlier rounds count as 0) or remove one.
- **Reset scores:** clears every score but keeps the teams and all the rows.
- **Finish game:** marks the final round and shows the results screen with the winner and standings. Ties are handled.
  - You can name the game (optional) when finishing, and rename it later.
  - **Reopen** a game that was finished by mistake.
- **Rematch:** a new game with the same teams, order and rules. **New game** asks whether to finish and save the current game, or discard it.
- **History:** a "boasting board" of finished games showing name, date, winner and final scores. Tap a game to see its full score grid. **Copy results** (or **Share** on phones) gives a summary for the group chat.
- **Target score:** when a team reaches it, a banner asks whether this is the final round.
- **Crash-proof:** every tap is saved immediately, and the previous good copy is kept as a backup (details below).
- **PWA:** installable and works offline. The **keep screen awake** option (on by default) stops the phone from sleeping mid-game.
- **Display options:** dark mode (auto, light or dark), three text sizes, and keyboard support on laptops (digits, Enter/Tab = next, arrows, Backspace, `-`, Esc).

## Run it locally

Any static file server works. From this folder:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

Opening `index.html` directly from disk also works, but the service worker (offline mode) only runs over `http://localhost` or `https://`.

## Deploy to GitHub Pages

1. Create a repository (for example `tally`) and push these files to the root of the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Tally score keeper"
   git branch -M main
   git remote add origin https://github.com/<you>/tally.git
   git push -u origin main
   ```
2. On GitHub, go to **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, then pick **main** and **/ (root)**, and save.
3. After a minute the app is live at `https://<you>.github.io/tally/`.

All paths are relative, so the app works from a project subfolder like `/tally/` or from a custom domain. `.nojekyll` tells GitHub Pages to serve the files as they are.

### Shipping an update

Change the `CACHE` name at the top of `sw.js` (for example `tally-v1.0.1`) whenever you deploy changes. Installed copies download the new files in the background and switch to them the next time the app is opened. Saved games aren't affected.

## Install on a phone

- **iPhone / iPad (Safari):** tap Share, then **Add to Home Screen**. Do this *before* your first game: the installed app keeps storage separate from Safari, so games started in a Safari tab won't show up in the installed app. Safari may also clear data for sites that aren't installed after a few weeks without use.
- **Android (Chrome):** use the **Install** banner on the setup screen, or ⋮ → **Install app**.

## How data is stored

Everything lives in the browser's `localStorage`, on the device and in the browser where you use it. Nothing is ever sent anywhere.

| Key | Contents |
| --- | --- |
| `tally:state` | Current game, history, settings and the cell you had selected |
| `tally:state:backup` | The previous good copy, used automatically if the main copy is ever unreadable |

- Each change is written synchronously the moment it happens, so if the browser or phone kills the app, it reopens exactly where you left off, including the selected cell.
- The app asks the browser for **persistent storage** so the data isn't cleared automatically. The Settings screen shows whether this was granted. Installing the app is the most reliable way to get it.
- If the app is open in two tabs, each tab picks up the other's changes, so they don't overwrite each other.
- Clearing your browser's site data deletes the games. There is deliberately no export feature.

## Single-file version

`npm run build:single` bundles everything into `dist/tally.html`, one self-contained page for hosts that serve a single file (such as a Claude artifact). That version skips the service worker, install prompts and Share button, and its **Auto** theme follows the host page. Saved games still live only in the browser.

## Project layout

```
index.html            App shell
css/app.css           Styles (light/dark tokens, mobile-first layout)
js/game.js            Pure game logic: totals, ranking, dealer, results text
js/store.js           Crash-safe localStorage save/load with backup
js/app.js             UI: screens, keypad, dialogs, history, settings, wake lock
sw.js                 Service worker (offline cache)
manifest.webmanifest  PWA manifest
icons/                App icons (regular, maskable, Apple touch, SVG favicon)
scripts/              Single-file build (dist/tally.html)
tests/run.mjs         Unit + end-to-end tests (Playwright)
```

## Tests

The tests use Playwright with Chromium and emulate a Pixel 7 phone. They cover:
- scoring and keypad behaviour
- totals that include partial rounds
- reload and crash recovery from the backup copy
- drag and arrow reordering, adding and deleting teams, and inserting and deleting rounds
- the target banner, reset, finish, reopen, rematch, and the new-game prompt
- history, dark mode and text size
- the wake lock, sticky headers, offline loading and the manifest

```bash
npm install
npx playwright install chromium    # first time only
npm test                           # headless
npm run test:headed                # visible browser window
```

On a Linux machine without a display, run the headed suite with `xvfb-run -a npm run test:headed`. Screenshots are saved to `tests/screenshots/`.
Headless Chromium always refuses screen wake locks (it has no real screen), so the wake-lock checks only run in headed mode.

## Browser support

The app needs a current version of Safari (iOS 16.4+), Chrome, Edge, Firefox or Samsung Internet. Keep-screen-awake uses the Screen Wake Lock API. Chrome supports it. On iPhone, Safari tabs support it from iOS 16.4, but apps installed to the home screen need iOS 18.4 or later. Where it isn't available, the setting is shown as unsupported and the app works normally otherwise.
