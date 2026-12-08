(function () {
'use strict';
/* ============================================================
   Spaced repetition for the study deck — SM-2 style.
   Why this works for short study spans:
   • Cards you get wrong come back within the same sitting.
   • Cards you know are pushed days out, so they stop wasting time.
   • A 5-minute sprint always fills its time with the highest-yield
     cards: overdue first, then new, never the ones already solid.
   ============================================================ */

const LS_SCHED = 'pr_srs_v1';
const LS_STREAK = 'pr_streak_v1';

/* Storage that survives sandboxed iframes, private mode and file:// URLs.
   Some preview sandboxes expose a localStorage shim that mangles values,
   so every write is verified and anything corrupt falls back to memory. */
const MEM = Object.create(null);
let LS_OK = (function () {
  try {
    const probe = JSON.stringify({ t: Date.now() });
    window.localStorage.setItem('__srs_probe', probe);
    const back = window.localStorage.getItem('__srs_probe');
    window.localStorage.removeItem('__srs_probe');
    return back === probe;
  } catch (e) { return false; }
})();
function lsGet(k) {
  if (LS_OK) {
    try {
      const v = window.localStorage.getItem(k);
      if (v != null) return JSON.parse(v);
    } catch (e) { LS_OK = false; }
  }
  return k in MEM ? MEM[k] : null;
}
function lsSet(k, v) {
  MEM[k] = v;
  if (!LS_OK) return;
  try {
    const str = JSON.stringify(v);
    window.localStorage.setItem(k, str);
    // verify the round-trip; if the shim corrupts it, stop trusting it
    if (window.localStorage.getItem(k) !== str) LS_OK = false;
  } catch (e) { LS_OK = false; }
}

/* easiness: 1.3 (hard) … 2.8 (easy), starting at 2.5 like SM-2 */
const EF_START = 2.5, EF_MIN = 1.3, EF_MAX = 2.8;
/* first successful interval (days) by grade, then multiplied by EF */
const FIRST_INT = { 1: 1, 2: 3, 3: 7 };
/* graduation: a card is "learned" once its interval passes this */
const GRADUATED_DAYS = 21;
const DAY_MS = 86400000;
/* a lapse (AGAIN) resets the interval and eases the card down */
const LAPSE_STEP = 60 * 1000; // 1 minute: comes back inside the same 5-minute sprint

function now() { return Date.now(); }

function load() {
  const raw = lsGet(LS_SCHED);
  return (raw && typeof raw === 'object') ? raw : {};
}
function save(db) { lsSet(LS_SCHED, db); }
function loadStreak() {
  const r = lsGet(LS_STREAK) || {};
  // NB: never use | 0 on timestamps — it truncates to 32 bits (13-digit ms)
  return {
    streak: Math.max(0, Math.floor(+r.streak || 0)),
    best: Math.max(0, Math.floor(+r.best || 0)),
    last: Math.floor(+r.last || 0),
    today: Math.max(0, Math.floor(+r.today || 0))
  };
}
function saveStreak(s) { lsSet(LS_STREAK, s); }

/* ---------- scheduling ---------- */
function blank() { return { ef: EF_START, reps: 0, lapses: 0, due: 0, ivl: 0, seen: 0 }; }

/* due in ms; 0 means "never seen" */
function dueAt(db, id) {
  const r = db[id];
  return r ? (r.due || 0) : 0;
}

function isNew(db, id) { return !db[id] || !db[id].seen; }

function isDue(db, id, t) {
  const r = db[id];
  if (!r || !r.seen) return true;      // new cards are always "due"
  return (r.due || 0) <= (t || now());
}

/* SM-2 update. grade: 0 AGAIN, 1 HARD, 2 GOOD, 3 EASY */
function grade(db, id, g, t) {
  t = t || now();
  const r = db[id] ? Object.assign({}, db[id]) : blank();
  const first = !r.seen;
  r.seen = (r.seen || 0) + 1;

  if (g === 0) {
    /* lapse: show it again soon, shrink the interval, ease down */
    r.lapses = (r.lapses || 0) + 1;
    r.reps = 0;
    r.ef = Math.max(EF_MIN, r.ef - 0.2);
    r.ivl = LAPSE_STEP;
    r.due = t + LAPSE_STEP;
    db[id] = r;
    return r;
  }

  if (first || (r.reps | 0) === 0) {
    /* first successful pass: short, fixed starting interval */
    r.ivl = FIRST_INT[g] * DAY_MS;
    r.reps = 1;
  } else {
    /* classic SM-2: interval grows by the easiness factor */
    const mult = g === 1 ? Math.max(1.2, r.ef - 0.3) : g === 3 ? r.ef + 0.15 : r.ef;
    r.ivl = Math.max(DAY_MS, Math.round((r.ivl || DAY_MS) * mult));
    r.reps = (r.reps | 0) + 1;
  }
  /* ease drifts with the grade */
  r.ef = Math.min(EF_MAX, Math.max(EF_MIN, r.ef + (g === 3 ? 0.15 : g === 1 ? -0.15 : 0)));
  r.due = t + r.ivl;
  db[id] = r;
  return r;
}

/* ---------- deck ordering ---------- */
/* Order for a short sitting ("interleaved due + new", the method used by
   Anki-style schedulers): cards you are about to forget come first, then a
   steady trickle of new cards, and anything scheduled for later comes last.
   Results:
   • a 5-minute sprint never wastes time on cards you already know,
   • wrong cards resurface inside the same sitting (10-minute lapse step),
   • both courses and all units stay interleaved. */
function orderSprint(cards, db, t) {
  t = t || now();
  const lapsed = [], overdue = [], fresh = [], later = [];
  cards.forEach(c => {
    const r = db[c.id];
    if (!r || !r.seen) { fresh.push(c); return; }
    const d = r.due || 0;
    if (d <= t) {
      // a card that lapsed keeps reps at 0 — revisit it first
      if ((r.reps | 0) === 0) lapsed.push(c);
      else overdue.push(c);
    } else {
      later.push({ c, due: d });
    }
  });
  overdue.sort((a, b) => (db[a.id].due || 0) - (db[b.id].due || 0));
  later.sort((a, b) => a.due - b.due);

  /* interleave new cards across units so neither course disappears */
  const byUnit = {};
  fresh.forEach(c => { (byUnit[c.unit] = byUnit[c.unit] || []).push(c); });
  const units = Object.keys(byUnit);
  const freshMix = [];
  let more = true;
  while (more) {
    more = false;
    units.forEach(u => { if (byUnit[u].length) { freshMix.push(byUnit[u].shift()); more = true; } });
  }

  /* weave new cards through the due queue instead of stacking them at the end */
  const core = lapsed.concat(overdue);
  const out = [];
  let ni = 0;
  for (let i = 0; i < core.length; i++) {
    out.push(core[i]);
    // one new card after every 3 scheduled ones keeps the sitting varied
    if (ni < freshMix.length && (i + 1) % 3 === 0) out.push(freshMix[ni++]);
  }
  while (ni < freshMix.length) out.push(freshMix[ni++]);
  return out.concat(later.map(x => x.c));
}

/* ---------- stats for the HUD ---------- */
function stats(cards, db, t) {
  t = t || now();
  let due = 0, fresh = 0, learned = 0, seen = 0, lapsing = 0;
  cards.forEach(c => {
    const r = db[c.id];
    if (!r || !r.seen) { fresh++; return; }
    seen++;
    if ((r.due || 0) <= t) {
      // a card in the 10-minute lapse window still counts: it is coming back
      if ((r.reps | 0) === 0) lapsing++;
      else due++;
    }
    if ((r.ivl || 0) >= GRADUATED_DAYS * DAY_MS) learned++;
  });
  return { due, fresh, seen, learned, lapsing, total: cards.length };
}

/* daily streak: one full sitting per calendar day keeps it alive */
function touchStreak() {
  const s = loadStreak();
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const today = day.getTime();
  if (s.last !== today) {
    const yest = today - DAY_MS;
    s.streak = (s.last === yest) ? (s.streak || 0) + 1 : 1;
    s.last = today;
    s.today = 0;
    if (s.streak > (s.best || 0)) s.best = s.streak;
  }
  s.today = (s.today || 0) + 1;
  saveStreak(s);
  return s;
}

window.__SRS = {
  load, save, grade, dueAt, isNew, isDue, orderSprint, stats, touchStreak,
  loadStreak, saveStreak,
  storageOK: () => LS_OK,
  GRADUATED_DAYS, DAY_MS, LAPSE_STEP,
  reset(ids) {
    const db = load();
    ids.forEach(id => { delete db[id]; });
    save(db);
  }
};
})();
