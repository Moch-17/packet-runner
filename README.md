# PACKET RUNNER

A neon endless-runner review arcade built from the **CPE 411 · Web Engineering** and
**CPE 408 · Elective 4 (Web Apps Development II)** Unit 1–2 student handouts
(BulSU Meneses Campus, A.Y. 2026–2027, 2nd Semester).

You are a packet sprinting down the HTTP lane. Collect data bits, dodge
`404` / `500` / `409` error blocks, and when a **question gate** looms, steer into the
portal holding the correct answer.

## Play

Open `index.html` in any browser. No server, no build step, no dependencies.

**DEPLOY asks what you are reviewing before the run starts:** Mixed (all four units),
CPE 411 Web Engineering, CPE 408 Elective 4, or a single unit. Only questions from
that focus appear, and your last choice is remembered (`pr_focus_v1`). Press
`1`–`7` or arrow keys + `Enter` to pick, `Esc` to cancel.

| Action | Keyboard | Touch |
| --- | --- | --- |
| Switch lane | `←` `→` or `A` `D` | Swipe left/right, on-screen arrows, or tap a side of the road |
| Boost | `↑` or `W` (hold) | Hold ▲ |
| Brake | `↓` or `S` (hold) | Hold ▼ |
| Choose what to review | `Enter`/click DEPLOY, then `1`–`7` | Tap a focus card |
| Answer a gate | `1` `2` `3`, or steer into a portal and hold | Tap an answer card |
| Pause | `P` / `Esc` | ❚❚ button |
| Finish & exit (ends run, logs score) | `H` | exit icon in the HUD |
| Run again from the summary | `R` | RUN AGAIN button |

## Rules — endless mode

- The run **never ends on its own**. There is no life count, no fail screen, no timeout
  death. You keep going until *you* decide to exit.
- **Stamina** (top-left) powers your multiplier. Error blocks drain ~11%, wrong
  answers and timeouts drain ~18%, and clearing a gate gives back 8%. It recharges
  slowly on its own, so you can always keep playing — but low stamina means a leaner
  multiplier and a red warning.
- **Data bits** +score and nudge your multiplier up; every 8 in a row is a combo.
- **Gates**: a question appears when the gate is close. Answer correctly for
  `100 × multiplier`, +0.25× multiplier, and a streak bonus every 5 clears.
  Missed items are collected and recapped when you decide to finish.
- Speed ramps continuously as a difficulty curve.
- **Finish & exit** anytime with the exit icon in the HUD (or `H`). That logs the run
  to the leaderboard and shows your summary. `P` pauses at any point.

## Review coverage — 90 quiz items · 200 study cards

| Unit | Items | Topics |
| --- | --- | --- |
| CPE 411 · U1 | 18 | Web vs conventional engineering, six app categories, characteristics, static/SPA/PWA/SSR, Elective 3 baseline |
| CPE 411 · U2 | 27 | Process models vs approach/framework/method, Waterfall/Incremental/Spiral/Prototyping, Agile, Scrum roles/artifacts/events, Kanban WIP, requirements engineering, user stories, Given/When/Then, backlog |
| CPE 408 · U1 | 22 | Request/response anatomy, safe & idempotent methods, status codes (401 vs 403, 4xx vs 5xx, 303/409/415), headers & content negotiation, routing/middleware/handler, free stacks, `.env` |
| CPE 408 · U2 | 23 | Validation vs sanitization vs output escaping, XSS, CSRF & 403, PRG & 303, multi-step form state, flash messages, upload allowlist/size/signature, EJS tags, layouts |

Each answer shows a one-line explanation drawn from the handout. The **UNIT NOTES**
screen (from the menu, pause, or game over) holds a condensed four-tab review sheet.

## Study Deck (flash cards for both courses)

Open **STUDY DECK** from the menu, the pause screen, or the run summary.

- **200 flip cards** — exactly **50 per unit** across the four handouts:
  - **CPE 411 · Web Engineering** — Unit 1 Foundations (**50 cards**), Unit 2 Process & Requirements (**50**)
  - **CPE 408 · Elective 4** — Unit 1 HTTP & Data (**50**), Unit 2 Forms & Security (**50**)
- **Front = the question, back = the answer.** Prompts are written as questions
  (“What is web engineering?”), definitions asks (“GET vs POST — the difference?”),
  scenarios, and true/false checks, so you always read the prompt first and reveal the answer after.
- **Filters:** `MIXED · BOTH`, `CPE 411 · WEB ENG`, `CPE 408 · ELECTIVE 4`, plus a per-unit tab.
  The mixed deck round-robins between units so both courses stay in rotation.
- **Two modes:**
  - **⚡ 5-MINUTE SPRINT** (default) — spaced repetition for short study spans. Grade each
    card after the answer: **1 AGAIN · 2 HARD · 3 GOOD · 4 EASY**. Cards you get wrong come
    back in about a minute, inside the same sitting; cards you know are pushed days out
    (3d → 7.5d → 18.75d → …) so they stop eating your time. The deck is re-ordered as
    *lapsing → overdue → new (interleaved across units) → later*, which is the
    Anki-style "highest-yield first" ordering.
  - **▤ FULL DECK** — plain browsing of all 200 cards, no timer, no grading.
- The sprint HUD shows **cards due**, **new cards left**, a **5:00 countdown** and your
  **daily streak**; progress saves per card on this device (`pr_srs_v1`).
- **Controls:** tap / click / `Space` flips · `1`–`4` grades · `←` `→` or swipe moves ·
  `S` switches sprint/full · `K` marks known · **SHUFFLE** · **RESET PROGRESS** clears
  the schedule for the active filter.
- Why this works with limited time: reviews are capped at five minutes, but the scheduler
  guarantees every minute goes to a card you are about to forget rather than one you
  already know — the same principle Anki and SuperMemo use.
- Cards are self-contained — they do not depend on the game engine, and work in the
  in-app preview too.

## Install & play offline (PWA)

Packet Runner is a full Progressive Web App — install it once and it runs with **no
internet at all** (the game, 90 questions, 200 cards, icons and styles are all cached).

- **Android / desktop Chrome, Edge:** menu **INSTALL · PLAY OFFLINE** → the browser's
  install prompt, or the ⊕ icon in the address bar.
- **iPhone / iPad Safari:** the button reads **ADD TO HOME SCREEN** and shows the
  Share → Add to Home Screen steps, because iOS does not expose an install prompt.
- The service worker (`sw.js`) precaches the entire app shell on first load and
  serves cache-first afterwards, so a flaky campus connection never breaks a run.
- Updating a deploy bumps the cache name (`packet-runner-v6`), so returning visitors
  get the new build instead of a stale one.

## Background music (optional, local-only)

From the menu, open **MUSIC & PLAYLIST**:

- **ADD TRACKS** opens your device's file picker (mp3, m4a, aac, ogg, opus, wav, flac, webm).
  Up to 20 tracks, 14 MB each.
- Tracks are stored in your **own browser** (IndexedDB) so the playlist survives reloads.
  **No file is ever uploaded** — not to Vercel, not to any server.
- Play/Pause, Previous/Next (auto-advances and loops), per-track play & remove, and a
  volume slider. `M` mutes/unmutes the music.
- A green music chip appears in the HUD while a track is playing; tap it to mute.
- Browsers block autoplay, so playback starts on your first tap or key press.

## Deploying to Vercel

Everything needed is in `deploy/`:

```
deploy/
├── deploy.sh            # one-command publish
├── README-DEPLOY.md     # drag-drop / CLI / GitHub instructions
└── site/                # exactly what gets deployed
    ├── index.html  questions.js  game.js  music.js
    ├── manifest.webmanifest  sw.js  vercel.json
```

Fastest path: run `cd deploy && ./deploy.sh` (it logs you in) — or drag `deploy/site`
into **vercel.com/new**. The site is fully static: **no build step, no dependencies**.
`sw.js` + `manifest.webmanifest` make it installable and playable offline.

## Responsiveness

Layouts are verified from **320×568 to 1920×1080**, including phone portrait and
landscape, small tablets, iPad, and desktop. Answers become full-width tappable rows on
phones, the HUD compacts below 360 px, and the question card reflows for short landscape
screens.

## Features

- Canvas runner at 60 fps, DPR-capped and particle-throttled on phones
- Endless run with stamina pressure; the run summary appears only when you exit
- Big, high-contrast question and answer typography (stacks to full-width taps on phones)
- Local high-score table (top 10 stored in `localStorage`, with `PR` initials)
- Screen shake, hit flash, particle bursts, portal glide, floating score pops
- WebAudio blips generated at runtime — no audio files; mute toggle in the menu
- Swipe, on-screen controls, and tap-to-answer for touch; full keyboard support
- Optional local background-music playlist (see above), PWA-installable and offline-capable
- **Question timer scales with the text** — the clock is computed per gate from the
  prompt plus the answers (≈8.5 s for a one-liner, up to 21 s for a long scenario),
  so you are never rushed on a wall of text. The world also slows while you decide.
- **Answer text is legible on the portals themselves** — each gate wraps and auto-fits
  its option text inside the frame, so you can read and steer without glancing away.
- Responsive across portrait phone, landscape phone, tablet, and desktop

## Deploying from this repo

The whole site lives in **`docs/`** — plain static files, no build step.

**Vercel:** the repo is linked to a Vercel project. Set **Root Directory = `docs`**
(Project → Settings → General → Root Directory), framework preset **Other / no
framework**, no build command. Every push to `main` then deploys automatically.

**GitHub Pages:** Settings → Pages → Source: *Deploy from a branch*, branch `main`,
folder **`/docs`**. The site then lives at `https://moch-17.github.io/packet-runner/`.

**Locally:** open `docs/index.html` directly — everything works from `file://` except
the service worker, because browsers only allow offline caching on HTTPS or localhost.

## Files

```
docs/
  index.html            layout, styles, screens
  questions.js          the 90-item question bank + unit metadata
  game.js               engine: projection renderer, entities, gates, input, audio, scores
  study-data.js         200 study-deck cards (50 per unit) for both courses
  srs.js                SM-2 spaced repetition: scheduling, sprint ordering, streaks
  study.js              flip-card controller (sprint/full modes, grading, filters, keyboard)
  icons/                PWA icons (192/512 + maskable) and apple-touch-icon
  music.js              optional local playlist (IndexedDB, never uploaded)
  manifest.webmanifest  PWA install metadata
  sw.js                 offline-first service worker (precaches the whole app shell)
  vercel.json           headers + clean URLs
```

Optional URL parameter for testing fast rendering: `index.html?speed=400` starts with
extra speed, `index.html?lite=1` uses a shorter draw distance.

*Handout-based study aid — not a graded activity.*
