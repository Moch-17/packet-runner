/* ============================================================
   PACKET RUNNER — game engine
   Canvas runner + knowledge gates. No dependencies.
   ============================================================ */
(() => {
'use strict';

/* ---------------- helpers ---------------- */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const rndInt = (a, b) => Math.floor(rnd(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const MEM = Object.create(null);
let LS_OK = true;
try { localStorage.setItem('__pr_test', '1'); localStorage.removeItem('__pr_test'); } catch (e) { LS_OK = false; }
const LS = {
  get(k, d) {
    if (!LS_OK) return k in MEM ? MEM[k] : d;
    try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return k in MEM ? MEM[k] : d; }
  },
  set(k, v) {
    MEM[k] = v;
    if (!LS_OK) return;
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
};

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = ('ontouchstart' in window) || matchMedia('(hover: none)').matches;

/* ---------------- audio ---------------- */
const AudioSys = {
  ctx: null, master: null, muted: LS.get('pr_muted', false),
  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.2;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; }
  },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); },
  setMuted(m) {
    this.muted = m; LS.set('pr_muted', m);
    if (this.master) this.master.gain.value = m ? 0 : 0.2;
    syncSoundButtons();
  },
  tone(freq, dur = 0.1, type = 'sine', vol = 0.4, delay = 0, slideTo = 0) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.02);
  },
  noise(dur = 0.2, vol = 0.3, cutoff = 900) {
    if (!this.ctx || this.muted) return;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
    const g = this.ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start();
  },
  pickup(n) { this.tone(540 + Math.min(n, 12) * 46, 0.07, 'triangle', 0.32); },
  correct() { this.tone(700, 0.1, 'triangle', 0.45); this.tone(1046, 0.16, 'triangle', 0.38, 0.085); this.tone(1568, 0.18, 'sine', 0.2, 0.16); },
  wrong() { this.tone(190, 0.28, 'sawtooth', 0.3, 0, 90); this.noise(0.16, 0.22, 700); },
  crash() { this.noise(0.32, 0.42, 620); this.tone(84, 0.3, 'square', 0.3, 0, 44); },
  gate() { this.tone(280, 0.14, 'sine', 0.2, 0, 480); },
  level() { this.tone(392, 0.1, 'triangle', 0.3); this.tone(587, 0.12, 'triangle', 0.3, 0.09); },
  over() { [523, 392, 311, 233].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.34, i * 0.15, f * 0.8)); this.noise(0.5, 0.16, 500); },
  click() { this.tone(620, 0.04, 'square', 0.16); },
  high() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.32, i * 0.1)); }
};

/* ---------------- canvas ---------------- */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d', { alpha: false });
let DRAW_DIST = 2600;
try {
  const qp = new URLSearchParams(location.search);
  if (qp.get('speed')) window.__FORCE_SPEED = Math.max(0, +qp.get('speed') || 0);
  if (qp.get('lite') === '1') window.__LITE = true;
} catch (e) {}
if (window.__LITE) DRAW_DIST = 2100;
const PLAYER_Z = 450;
const ASK_Z = 760;
const BASE_SPEED = 305, MAX_SPEED = 880;
/* per-question time is computed from how much text the player must read */
const QT_BASE = 4.0;        // fixed time to find the portals and steer in
const QT_PER_CHAR = 0.072;  // seconds granted per character of visible text
const QT_MIN = 10, QT_MAX = 45;
const HAZARD_PENALTY = 120;   // score lost when an error block hits you
const QUESTION_TIME = 14.0; // legacy fallback only

let W = 0, H = 0, DPR = 1, cx = 0, horizon = 0, yBot = 0;
let roadW = 0, laneW = 0, playerY = 0;
let stars = [], ridgeA = [], ridgeB = [];

function proj(z) {
  const t = clamp(z / DRAW_DIST, 0, 1);
  const k = Math.pow(1 - t, 2.2);
  return {
    y: horizon + k * (yBot - horizon),
    k,
    x: 0,
    sc: 0.24 + 0.76 * k
  };
}
const laneX = (lane, k) => cx + (lane - 1) * laneW * k;

function roundRect(x, y, w, h, r) {
  r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, isTouch ? 1.75 : 2);
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  cx = W / 2;
  horizon = H * 0.27;
  yBot = H + 80;
  roadW = Math.min(W * 0.94, 580);
  laneW = roadW / 3;
  playerY = proj(PLAYER_Z).y;

  stars = [];
  const n = Math.round((W * H) / 16000);
  for (let i = 0; i < n; i++) {
    stars.push({ x: Math.random() * W, y: Math.random() * horizon * 1.06, r: rnd(0.4, 1.7), tw: rnd(0, 6.28), sp: rnd(0.4, 1.4) });
  }
  ridgeA = []; ridgeB = [];
  let y = horizon;
  for (let i = 0; i <= 26; i++) { y += rnd(-H * 0.035, H * 0.028); y = clamp(y, horizon - H * 0.16, horizon + H * 0.01); ridgeA.push([(i / 26) * W, y]); }
  y = horizon + 4;
  for (let i = 0; i <= 20; i++) { y += rnd(-H * 0.028, H * 0.022); y = clamp(y, horizon - H * 0.1, horizon + H * 0.02); ridgeB.push([(i / 20) * W, y]); }
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 120));

/* ---------------- game state ---------------- */
const G = {
  state: 'menu',
  score: 0, displayScore: 0, mult: 1, streak: 0, bestStreak: 0,
  stamina: 100, invuln: 0, dist: 0, speed: BASE_SPEED, speedVis: 1,
  lane: 1, laneV: 1, boost: false, brake: false, boostPulse: 0, brakePulse: 0,
  timeScale: 1, tsTarget: 1,
  entities: [], particles: [], texts: [], rings: [],
  spawnAcc: 0, nextWaveAt: 700, nextGateAt: 1500, gatesSpawned: 0,
  gatesAnswered: 0, correctCount: 0, bits: 0, bitStreak: 0,
  wrongLog: [], asked: null, activeGate: null,
  qPool: [], lastGate: null,
  /* finish-line: every question in the chosen focus set must be answered
     correctly. cleared[] holds the indices already nailed; missed[] queues the
     ones that were wrong and must come back before the run can finish. */
  cleared: {}, clearedCount: 0, targetCount: 0, missed: [], runCleared: false,
  focus: 'mixed', qTime: QUESTION_TIME,
  shakeT: 0, shakeMag: 0, flash: 0, flashColor: '244,63,94',
  resolveWait: 0,
  elapsed: 0, density: 1, savedThisRun: false,
  time: 0
};

/* leaderboard */
const LB_KEY = 'pr_scores_v1';
function getScores() { const s = LS.get(LB_KEY, []); return Array.isArray(s) ? s : []; }
function saveScores(s) { LS.set(LB_KEY, s.slice(0, 10)); }
function qualifies(score) {
  if (score <= 0) return false;
  const s = getScores();
  return s.length < 10 || score > s[s.length - 1].score;
}
const bestScore = () => { const s = getScores(); return s.length ? s[0].score : 0; };

/* ---------------- DOM refs ---------------- */
const $ = id => document.getElementById(id);
const dom = {
  hud: $('hud'), hearts: $('hearts'), score: $('score'), mult: $('mult'), speed: $('speedpill'),
  staminaBar: $('staminaBar'), staminaFill: $('staminaFill'), staminaTxt: $('staminaTxt'),
  qconfirm: $('qconfirm'), qconfirmfill: $('qconfirmfill'), qconfirmtext: $('qconfirmtext'),
  qcard: $('qcard'), qunit: $('qunit'), qtype: $('qtype'), qtext: $('qtext'), qbar: $('qbarfill'),
  deck: $('deck'), toast: $('toast'), toastTitle: $('toastTitle'), toastText: $('toastText'),
  touch: $('touch'), flash: $('flash'),
  menu: $('menu'), pause: $('pause'), over: $('over'), notes: $('notes'),
  runPick: $('runPick'), howPanel: $('howPanel'), focusPill: $('focusPill'), progPill: $('progPill'),
  lbList: $('lbList'), lbSub: $('lbSub'), lbListOver: $('lbListOver'), lbSubOver: $('lbSubOver'),
  finalScore: $('finalScore'), finalBest: $('finalBest'), overKicker: $('overKicker'),
  stAcc: $('stAcc'), stStreak: $('stStreak'), stGates: $('stGates'), stDist: $('stDist'),
  nameRow: $('nameRow'), nameInput: $('nameInput'), recap: $('recapPanel'),
  noteTabs: $('noteTabs'), notesBody: $('notesBody'),
  btnSound: $('btnSound'),
  staminaBar: $('staminaBar'), staminaFill: $('staminaFill'), staminaTxt: $('staminaTxt'),
  qconfirm: $('qconfirm'), qconfirmfill: $('qconfirmfill'), qconfirmtext: $('qconfirmtext')
};
let lastMultTxt = '';

/* ---------------- HUD ---------------- */
function renderHearts() {
  const st = G.stamina;
  dom.hearts.style.width = Math.round(132 * clamp(st / 100, 0.06, 1)) + 'px';
  dom.hearts.classList.toggle('low', st < 35);
  const lvl = G.staminaLevel;
  [...dom.hearts.children].forEach((b, i) => b.classList.toggle('on', i < lvl));
}
let lastStaminaTxt = '';
function renderStaminaBar() {
  const pct = Math.round(clamp(G.stamina, 0, 100));
  if (dom.staminaFill) dom.staminaFill.style.transform = 'scaleX(' + (pct / 100).toFixed(3) + ')';
  const txt = pct + '%';
  if (dom.staminaTxt && txt !== lastStaminaTxt) { dom.staminaTxt.textContent = txt; lastStaminaTxt = txt; }
  if (dom.staminaBar) dom.staminaBar.classList.toggle('low', pct < 22);
}
function updateHUD(force) {
  const sc = Math.round(G.displayScore);
  if (dom.score.textContent !== String(sc)) dom.score.textContent = sc;
  const mtxt = '×' + G.mult.toFixed(1);
  if (mtxt !== lastMultTxt || force) {
    dom.mult.textContent = mtxt;
    dom.mult.classList.toggle('hot', G.mult >= 3);
    lastMultTxt = mtxt;
  }
  if (force) renderHearts();
  const sp = (G.speed / BASE_SPEED).toFixed(1) + '×';
  if (dom.speed.textContent !== sp) dom.speed.textContent = sp;
  if (dom.progPill) {
    const txt = G.clearedCount + ' / ' + G.targetCount + ' CLEARED';
    if (dom.progPill.textContent !== txt) dom.progPill.textContent = txt;
    dom.progPill.classList.toggle('done', G.targetCount > 0 && G.clearedCount >= G.targetCount);
  }
}

/* ---------------- toast ---------------- */
let toastTimer = 0;
function showToast(kind, title, text, dur = 2.2) {
  dom.toast.className = 'on ' + kind;
  dom.toastTitle.textContent = title;
  dom.toastText.textContent = text;
  toastTimer = dur;
}
function hideToast() { dom.toast.className = ''; }

/* ---------------- questions ---------------- */
/* ---------------- review focus (chosen before the run) ---------------- */
const FOCUS = {
  mixed: { units: ['WE1', 'WE2', 'H1', 'H2'], label: 'MIXED · ALL FOUR UNITS', tag: '' },
  WE:    { units: ['WE1', 'WE2'],              label: 'CPE 411 · WEB ENGINEERING', tag: 'WEB ENG' },
  E4:    { units: ['H1', 'H2'],                label: 'CPE 408 · ELECTIVE 4',      tag: 'ELECTIVE 4' },
  WE1:   { units: ['WE1'],                     label: 'CPE 411 · UNIT 1',          tag: 'U1 FOUNDATIONS' },
  WE2:   { units: ['WE2'],                     label: 'CPE 411 · UNIT 2',          tag: 'U2 PROCESS' },
  H1:    { units: ['H1'],                      label: 'CPE 408 · UNIT 1',          tag: 'U1 HTTP' },
  H2:    { units: ['H2'],                      label: 'CPE 408 · UNIT 2',          tag: 'U2 FORMS' }
};
function focusUnits() {
  const f = FOCUS[G.focus] || FOCUS.mixed;
  return f.units;
}
function poolIndices() {
  const units = focusUnits();
  const idx = [];
  QUESTIONS.forEach((q, i) => { if (units.indexOf(q.u) >= 0) idx.push(i); });
  return idx;
}
/* ---------- finish line ----------
   A run is complete only when every question in the chosen focus set has been
   answered correctly. `missed` holds the ones that were wrong: they go back
   into the deck and must be cleared before the run can end. */
function resetProgress() {
  G.cleared = {};
  G.clearedCount = 0;
  G.missed = [];
  G.runCleared = false;
  const pool = poolIndices();
  G.targetCount = pool.length;
  G.qPool = shuffle(pool.slice());
}
function queueMissed(i) {
  if (G.missed.indexOf(i) < 0) G.missed.push(i);
}
function isRunComplete() {
  return G.targetCount > 0 && G.clearedCount >= G.targetCount;
}
/* next question: any never-seen item first; if only missed items are left,
   serve those; returns null when every item is cleared (finish line). */
function nextQuestionIndex() {
  /* never hand out an item that is already sitting in an unresolved gate, or
     one that is already cleared for this run */
  const live = new Set();
  for (let i = 0; i < G.entities.length; i++) {
    const e = G.entities[i];
    if (e.kind === 'gate' && !e.resolved && e.present && e.present.qIndex != null) live.add(e.present.qIndex);
  }
  const usable = q => !live.has(q) && !G.cleared[q];
  let idx = null;
  while (G.qPool.length) {
    const cand = G.qPool.pop();
    if (usable(cand)) { idx = cand; break; }
  }
  if (idx == null && G.missed.length) {
    const refill = shuffle(G.missed.filter(usable));
    G.missed = G.missed.filter(q => !usable(q));
    if (refill.length) {
      G.qPool = refill.slice();
      idx = G.qPool.pop();
    }
  }
  if (idx == null) return null;
  G.lastGate = idx;
  return idx;
}
function drawQuestion() {
  const idx = nextQuestionIndex();
  if (idx == null) return null;
  return QUESTIONS[idx];
}

/* ---------- reading-aware timer ----------
   The clock grows with the text the player actually has to read:
   the prompt, plus the longest answer they may have to scan. */
function questionTime(p) {
  const q = p.q;
  /* Reading budget, measured in characters the player must actually process:
     - the prompt, read in full
     - the longest option, read in full (it may be the right answer)
     - the other options, skimmed
     Every answer in the gate is one of the visible options, so the budget has
     to cover the worst case, not the average. A prompt and its options are
     never clocked on a short fixed window: the longer the text, the more time,
     with no cap inside the range of this deck. */
  /* The old version weighted only the longest option in full and skimmed the
     rest, so two prompts of equal length could be handed very different clocks
     depending on how the correct answer happened to be distributed. Count every
     character the player can see on the gate instead: prompt + all options,
     with the two shortest skimmed rather than the longest ignored. */
  let total = 0;
  for (let i = 0; i < p.opts.length; i++) total += p.opts[i].length;
  const chars = (q.q || '').length + total;
  const secs = QT_BASE + chars * QT_PER_CHAR;
  return Math.round(Math.max(QT_MIN, Math.min(QT_MAX, secs)) * 10) / 10;
}
function prepareGate(q) {
  const correct = q.o[q.a];
  const others = shuffle(q.o.filter((_, i) => i !== q.a));
  const n = Math.min(3, q.o.length);
  const opts = [correct];
  for (let i = 0; i < n - 1 && i < others.length; i++) opts.push(others[i]);
  const built = shuffle(opts);
  return { q, opts: built, correctIdx: built.indexOf(correct), correctText: correct };
}

/* portals lanes for 2 or 3 options */
const gateLanes = n => n === 2 ? [0, 2] : [0, 1, 2];

/* ---------------- screens ---------------- */
function showScreen(name) {
  [dom.menu, dom.pause, dom.over, dom.notes].forEach(s => s.classList.add('hidden'));
  if (name === 'menu') dom.menu.classList.remove('hidden');
  if (name === 'pause') dom.pause.classList.remove('hidden');
  if (name === 'over') dom.over.classList.remove('hidden');
  if (name === 'notes') dom.notes.classList.remove('hidden');
}
function hideAllScreens() {
  document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
}

/* ---------------- pre-run focus picker ---------------- */
const LS_FOCUS = 'pr_focus_v1';
function loadFocus() {
  try {
    const f = localStorage.getItem(LS_FOCUS);
    if (f && FOCUS[f]) G.focus = f;
  } catch (e) {}
}
function saveFocus() {
  try { localStorage.setItem(LS_FOCUS, G.focus); } catch (e) {}
}
function focusCount(units) {
  let n = 0;
  QUESTIONS.forEach(q => { if (units.indexOf(q.u) >= 0) n++; });
  return n;
}
function buildRunPicker() {
  const grid = $('rpGrid');
  if (!grid) return;
  const rows = [
    { id: 'mixed', key: 'MIX', name: 'Mixed — all units', meta: focusCount(FOCUS.mixed.units) + ' items · full coverage', color: '#67e8f9', wide: true, mixed: true },
    { id: 'WE',    key: 'BOTH', name: 'Web Engineering', meta: 'CPE 411 · U1 + U2 · ' + focusCount(FOCUS.WE.units) + ' items', color: '#22d3ee' },
    { id: 'E4',    key: 'BOTH', name: 'Elective 4', meta: 'CPE 408 · U1 + U2 · ' + focusCount(FOCUS.E4.units) + ' items', color: '#fbbf24' },
    { id: 'WE1',   key: 'U1', name: 'Web Eng · Unit 1', meta: 'Foundations · ' + focusCount(['WE1']) + ' items', color: '#22d3ee' },
    { id: 'WE2',   key: 'U2', name: 'Web Eng · Unit 2', meta: 'Process & requirements · ' + focusCount(['WE2']) + ' items', color: '#a78bfa' },
    { id: 'H1',    key: 'U1', name: 'Elective 4 · Unit 1', meta: 'HTTP & runtime · ' + focusCount(['H1']) + ' items', color: '#fbbf24' },
    { id: 'H2',    key: 'U2', name: 'Elective 4 · Unit 2', meta: 'Forms & security · ' + focusCount(['H2']) + ' items', color: '#a3e635' }
  ];
  grid.innerHTML = '';
  rows.forEach((r, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'rp-opt' + (r.wide ? ' wide' : '') + (r.mixed ? ' mixed' : '');
    b.dataset.focus = r.id;
    b.innerHTML = '<span class="k">' + (i + 1) + ' · ' + escapeHtml(r.key) + '</span>' +
      '<span class="n"><i style="background:' + r.color + '"></i>' + escapeHtml(r.name) + '</span>' +
      '<span class="m">' + escapeHtml(r.meta) + '</span>';
    b.addEventListener('click', () => pickFocus(r.id));
    grid.appendChild(b);
  });
}
function openRunPicker() {
  if (!dom.runPick) return;
  AudioSys.init(); AudioSys.click();
  buildRunPicker();
  G.state = 'pick';
  dom.menu.classList.remove('hidden');
  dom.runPick.hidden = false;
  if (dom.howPanel) dom.howPanel.classList.add('hidden');
  document.body.classList.add('picking');
  const first = dom.runPick.querySelector('.rp-opt');
  if (first && first.focus) first.focus({ preventScroll: true });
}
function closeRunPicker(toMenu) {
  if (!dom.runPick) return;
  dom.runPick.hidden = true;
  document.body.classList.remove('picking');
  if (toMenu !== false) G.state = 'menu';
}
function pickFocus(id) {
  if (!FOCUS[id]) id = 'mixed';
  G.focus = id;
  saveFocus();
  AudioSys.click();
  closeRunPicker(false);
  startRun();
}

function renderLeaderboard(el, sub, limit, highlightSlot) {
  const s = getScores().slice(0, limit);
  el.innerHTML = '';
  if (!s.length) {
    el.innerHTML = '<li class="lbempty" style="grid-template-columns:1fr;background:none;border:none">No runs yet — set the first record.</li>';
    sub.textContent = 'TOP ' + limit;
    return;
  }
  s.forEach((e, i) => {
    const li = document.createElement('li');
    li.className = (i === 0 ? 'top1' : '') + (highlightSlot === i ? ' fresh' : '');
    const d = new Date(e.t || 0);
    const date = isNaN(d.getTime()) ? '' : (d.getMonth() + 1) + '/' + d.getDate();
    li.innerHTML = `<span class="rank">${String(i + 1).padStart(2, '0')}</span>` +
      `<span class="nm">${escapeHtml(e.name || 'YOU')}</span>` +
      `<span class="ac">${e.acc != null ? e.acc + '% · ' + date : date}</span>` +
      `<span class="sc">${Math.round(e.score).toLocaleString()}</span>`;
    el.appendChild(li);
  });
  sub.textContent = 'TOP ' + limit;
}
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* ---------------- run lifecycle ---------------- */
function startRun() {
  AudioSys.init(); AudioSys.resume();
  G.state = 'playing';
  G.score = 0; G.displayScore = 0; G.mult = 1; G.streak = 0; G.bestStreak = 0;
  G.stamina = 100; G.staminaLevel = 3; G.invuln = 0; G.dist = 0; G.speed = BASE_SPEED; G.speedVis = 1;
  G.lane = 1; G.laneV = 1; G.boost = false; G.brake = false;
  G.timeScale = 1; G.tsTarget = 1;
  G.entities = []; G.particles = []; G.texts = []; G.rings = [];
  G.spawnAcc = 0; G.nextWaveAt = 380; G.nextGateAt = 900; G.gatesSpawned = 0;
  G.gatesAnswered = 0; G.correctCount = 0; G.bits = 0; G.bitStreak = 0;
  G.wrongLog = []; G.asked = null; G.activeGate = null; G.lastGate = null;
  G.clearedRun = false; G.finishAt = 0;
  resetProgress();
  G.qTime = QUESTION_TIME;
  if (dom.focusPill) {
    const f = FOCUS[G.focus] || FOCUS.mixed;
    dom.focusPill.textContent = G.focus === 'mixed' ? 'MIXED · 4 UNITS'
      : (f.tag || f.label.replace('CPE 411 · ', '').replace('CPE 408 · ', ''));
    dom.focusPill.style.color = G.focus === 'H1' ? '#fbbf24' : G.focus === 'WE2' ? '#a78bfa'
      : G.focus === 'H2' ? '#a3e635' : '#8fe9fb';
  }
  G.shakeT = 0; G.shakeMag = 0; G.flash = 0; G.resolveWait = 0;
  G.elapsed = 0; G.savedThisRun = false;
  G.runId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  dom.flash.style.opacity = '0';
  hideAllScreens(); hideQuestion(); hideToast();
  dom.hud.classList.remove('hidden');
  document.body.classList.add('in-run');
  renderHearts(); updateHUD(true);
  // instant action: mouthful of bits in the middle lane, then the first gate
  for (let i = 0; i < 3; i++) spawnEntity('bit', 1, 1180 + i * 118);
  spawnEntity('gate', 1, DRAW_DIST * 0.995);
  spawnWave(true);
  setTimeout(() => {
    if (G.state === 'playing' && !G.asked) showToast('info', 'GATE AHEAD', 'Answer portals inbound — steer into one, or press 1 / 2 / 3.', 2.6);
  }, 2600);
  showToast('info', 'REQ SENT', 'Run the pipeline — collect data bits, dodge errors.', 1.8);
  AudioSys.level();
}

function pauseRun() {
  if (G.state !== 'playing') return;
  if (holdState) cancelHold();
  G.state = 'paused';
  showScreen('pause');
  const line = $('pauseProgress');
  if (line) {
    const left = Math.max(0, G.targetCount - G.clearedCount);
    line.textContent = G.clearedCount + ' / ' + G.targetCount + ' CLEARED · ' + left + ' TO GO';
  }
  const warn = $('pauseWarn');
  if (warn) warn.style.display = G.clearedCount >= G.targetCount ? 'none' : '';
}
function resumeRun() {
  if (G.state !== 'paused') return;
  G.state = 'playing';
  hideAllScreens();
  AudioSys.resume();
}
function quitRun() {
  G.state = 'menu';
  G.stamina = 100; G.staminaLevel = 3;
  G.entities = []; G.particles = []; G.texts = []; G.rings = [];
  G.asked = null; G.activeGate = null;
  hideAllScreens();
  hideQuestion(); hideToast();
  dom.hud.classList.add('hidden');
  renderLeaderboard(dom.lbList, dom.lbSub, 5, -1);
  showScreen('menu');
}

function endRun(cleared) {
  if (G.state !== 'playing' && G.state !== 'paused') return;
  G.clearedRun = cleared === true;
  AudioSys.over();
  G.shakeT = 0.5; G.shakeMag = 14;
  G.flash = 1; G.flashColor = '34,211,238';
  burst(cx, playerY, 40, ['#22d3ee', '#a78bfa', '#a3e635', '#ffffff'], 420, 1.0);
  hideQuestion(); hideToast();
  showGameOver();
}

function showGameOver() {
  G.state = 'over';
  dom.hud.classList.add('hidden');
  const s = Math.round(G.score);
  dom.finalScore.textContent = '0';
  dom.finalBest.innerHTML = 'BEST <b>' + Math.round(Math.max(bestScore(), s)).toLocaleString() + '</b>';
  const acc = G.gatesAnswered ? Math.round((G.correctCount / G.gatesAnswered) * 100) : 0;
  dom.stAcc.textContent = acc + '%';
  dom.stStreak.textContent = G.bestStreak;
  dom.stGates.textContent = G.gatesAnswered;
  dom.stDist.textContent = Math.round(G.dist / 10) + 'm';
  const isBest = s > 0 && s >= bestScore();
  const rank = s >= 12000 ? 'NETWORK ARCHITECT' : s >= 8000 ? 'PIPELINE ENGINEER' : s >= 5000 ? 'ROUTE HANDLER' : s >= 2500 ? 'MIDDLEWARE' : s >= 800 ? 'PACKET CADET' : 'HEADER ROOKIE';
  const f = FOCUS[G.focus] || FOCUS.mixed;
  const setName = G.focus === 'mixed' ? 'ALL FOUR UNITS'
    : (f.tag || f.label.replace('CPE 411 · ', '').replace('CPE 408 · ', ''));
  if (G.clearedRun) {
    dom.overKicker.textContent = '✔ REVIEW COMPLETE · ' + setName;
  } else {
    dom.overKicker.textContent = isBest ? 'NEW BEST RUN' : 'RUN LOGGED · ' + rank;
  }
  dom.overKicker.className = 'over-kicker' + (isBest || G.clearedRun ? ' good' : '');
  // recap
  const note = $('overNote');
  if (note) {
    note.textContent = G.clearedRun
      ? 'Finish line crossed — every item in this set answered correctly.'
      : 'You exited early. Your score is on the board below.';
  }
  dom.recap.innerHTML = '';
  /* progress toward the finish line, then what is still missing */
  const left = Math.max(0, G.targetCount - G.clearedCount);
  const ph = document.createElement('h3');
  ph.textContent = G.clearedRun ? 'SET COMPLETE' : 'SET PROGRESS';
  dom.recap.appendChild(ph);
  const prog = document.createElement('p');
  prog.className = 'rc' + (G.clearedRun ? ' perfect' : '');
  prog.innerHTML = G.clearedRun
    ? '<b>' + G.clearedCount + ' / ' + G.targetCount + ' cleared.</b>You finished the ' +
      escapeHtml(setName) + ' reviewer with no item left behind.'
    : '<b>' + G.clearedCount + ' / ' + G.targetCount + ' cleared · ' + left + ' still open.</b>' +
      'The finish line needs every item answered correctly — the open ones come back next run.';
  dom.recap.appendChild(prog);
  const h = document.createElement('h3'); h.textContent = 'MISSED ITEMS'; dom.recap.appendChild(h);
  if (!G.wrongLog.length) {
    const p = document.createElement('p');
    p.className = 'rc perfect';
    p.innerHTML = (G.gatesAnswered || G.clearedRun)
      ? '<b>Flawless pipeline.</b>Every gate cleared.'
      : '<b>No gates answered.</b>Steer into a glowing gate to answer.';
    dom.recap.appendChild(p);
  } else {
    G.wrongLog.slice(-3).forEach(w => {
      const p = document.createElement('p');
      p.className = 'rc';
      p.innerHTML = '<b>' + escapeHtml(w.q) + '</b>Correct: <span class="ans">' + escapeHtml(w.correct) + '</span>' + (w.why ? ' — ' + escapeHtml(w.why) : '');
      dom.recap.appendChild(p);
    });
  }
  const qualify = qualifies(s);
  dom.nameRow.classList.toggle('hidden', !qualify);
  if (qualify) {
    dom.nameInput.value = (LS.get('pr_lastname', '') || 'YOU').slice(0, 3).toUpperCase();
  }
  renderLeaderboard(dom.lbListOver, dom.lbSubOver, 5, -1);
  showScreen('over');
  // count-up animation
  const t0 = performance.now();
  const dur = reduceMotion ? 0 : 700;
  (function tick(t) {
    const p = dur ? clamp((t - t0) / dur, 0, 1) : 1;
    dom.finalScore.textContent = Math.round(s * (1 - Math.pow(1 - p, 3))).toLocaleString();
    if (p < 1) requestAnimationFrame(tick);
  })(t0);
  if (isBest && s > 0) AudioSys.high();
  // auto-save so nothing is lost if they retry instantly
  if (qualify) commitScore(true);
  G.state = 'over';
}

let savedSlot = -1;
function commitScore(silent) {
  const s = Math.round(G.score);
  if (!qualifies(s)) return;
  const scoreList = getScores();
  if (G.savedThisRun) {
    // update the previously saved entry with new initials
    const i = scoreList.findIndex(e => e.rid === G.runId);
    if (i >= 0) {
      scoreList[i].name = dom.nameInput.value.trim().toUpperCase().slice(0, 3) || 'YOU';
      saveScores(scoreList);
      LS.set('pr_lastname', scoreList[i].name);
      renderLeaderboard(dom.lbListOver, dom.lbSubOver, 5, i);
      renderLeaderboard(dom.lbList, dom.lbSub, 5, -1);
      AudioSys.click();
    }
    return;
  }
  const acc = G.gatesAnswered ? Math.round((G.correctCount / G.gatesAnswered) * 100) : 0;
  const name = (dom.nameInput.value.trim().toUpperCase().slice(0, 3)) || 'YOU';
  const entry = { name, score: s, acc, t: Date.now(), rid: G.runId };
  scoreList.push(entry);
  scoreList.sort((a, b) => b.score - a.score || a.t - b.t);
  saveScores(scoreList);
  G.savedThisRun = true;
  LS.set('pr_lastname', name);
  const slot = getScores().findIndex(e => e.rid === G.runId);
  savedSlot = slot;
  if (!silent) AudioSys.click();
  renderLeaderboard(dom.lbListOver, dom.lbSubOver, 5, slot);
  renderLeaderboard(dom.lbList, dom.lbSub, 5, -1);
  if (!silent) dom.nameRow.classList.add('hidden');
}

/* ---------------- questions UI ---------------- */
function showQuestion(gate) {
  G.asked = gate;
  G.activeGate = gate;
  gate.asked = true;
  gate.tMax = gate.tMax || questionTime(gate.present);
  gate.t = gate.tMax;
  G.qTime = gate.tMax;
  gate.steer = null;
  G.answerLane = G.lane;
  const p = gate.present, q = p.q, u = UNITS[q.u];
  dom.qunit.textContent = u.short;
  dom.qunit.style.color = u.color;
  dom.qtype.textContent = q.t.toUpperCase();
  dom.qtext.textContent = q.q;
  hideToast();
  dom.qcard.classList.add('on');
  dom.qcard.style.borderLeftColor = u.color;
  dom.qbar.style.background = 'linear-gradient(90deg,' + u.color + ',#a78bfa)';
  dom.qbar.style.transform = 'scaleX(1)';
  // deck
  dom.deck.innerHTML = '';
  const n = p.opts.length;
  dom.deck.className = 'on n' + n;
  p.opts.forEach((txt, i) => {
    const b = document.createElement('button');
    b.className = 'opt';
    b.type = 'button';
    b.innerHTML = `<span class="okey">${i + 1}<i>${isTouch ? 'HOLD' : 'KEY'}</i></span><span class="otext">${escapeHtml(txt)}</span>`;
    bindAnswerPress(b, i);
    dom.deck.appendChild(b);
  });
  if (dom.qconfirm) dom.qconfirm.classList.remove('on');
  G.tsTarget = 0.1;
  AudioSys.gate();
}

/* ------------------------------------------------------------------
   Answer buttons — press-and-hold on a touchscreen.
   A swipe that starts on the road can end up drifting across a choice,
   and a single-frame touch must never commit an answer. On touch the
   button only commits after a deliberate ~1s hold (with a filling ring so
   the state is never ambiguous); on mouse and keyboard it answers at once.
   ------------------------------------------------------------------ */
const HOLD_MS = 1000;
let holdState = null;

function clearHoldVisual(btn) {
  if (!btn) return;
  btn.classList.remove('holding');
  btn.style.removeProperty('--hold');
  const fill = btn.querySelector('.ohold');
  if (fill) fill.remove();
}

function cancelHold(btn) {
  if (!holdState) return;
  clearTimeout(holdState.timer);
  clearHoldVisual(holdState.btn);
  const was = holdState;
  holdState = null;
  if (was.onCancel) was.onCancel();
}

function bindAnswerPress(btn, idx) {
  btn.addEventListener('pointerdown', ev => {
    /* G.asked is the live question — only bail out once it is resolved */
    if (G.state !== 'playing' || !G.asked || G.asked.resolved) return;
    ev.preventDefault();

    /* mouse / trackpad: a click is already a deliberate act */
    if (ev.pointerType !== 'touch' && ev.pointerType !== 'pen') {
      chooseAnswer(idx);
      return;
    }

    if (holdState) cancelHold(btn);
    const fill = document.createElement('span');
    fill.className = 'ohold';
    fill.setAttribute('aria-hidden', 'true');
    btn.appendChild(fill);
    btn.classList.add('holding');
    btn.style.setProperty('--hold', '0');

    /* the ring fills for HOLD_MS; the answer only commits at the end */
    const start = performance.now();
    const id = btn;
    let raf = 0;
    let done = false;
    const step = now => {
      if (done || !holdState || holdState.btn !== id) return;
      const pct = Math.min(1, (now - start) / HOLD_MS);
      id.style.setProperty('--hold', String(pct));
      if (pct < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);

    const timer = setTimeout(() => {
      if (!holdState || holdState.btn !== id) return;
      done = true;
      cancelAnimationFrame(raf);
      clearHoldVisual(id);
      holdState = null;
      try { if (navigator.vibrate) navigator.vibrate(14); } catch (err) {}
      chooseAnswer(idx);
    }, HOLD_MS);

    holdState = {
      btn: id, timer, idx,
      onCancel: () => { done = true; cancelAnimationFrame(raf); }
    };

    /* a lift, a slide-off or an interrupted touch aborts the hold */
    const abort = () => {
      if (holdState && holdState.btn === id) cancelHold();
    };
    btn.addEventListener('pointerup', abort, { once: true });
    btn.addEventListener('pointerleave', abort, { once: true });
    btn.addEventListener('pointercancel', abort, { once: true });
  });

  /* keyboard still works, and a mouse click is unaffected */
  btn.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); chooseAnswer(idx); }
  });
}

function updateConfirmMeter() {
  const g = G.asked;
  const box = dom.qconfirm, fill = dom.qconfirmfill, label = dom.qconfirmtext;
  if (!g || !box) return;
  const lanes = gateLanes(g.present.opts.length);
  const pi = lanes.indexOf(G.lane);
  if (pi < 0) { box.classList.remove('on'); return; }
  box.classList.add('on');
  const t = g.steer ? g.steer.t : 0;
  const moved = g.steer && g.steer.moved;
  const names = g.present.opts.length === 2 ? ['LEFT', 'RIGHT'] : ['LEFT', 'CENTRE', 'RIGHT'];
  const nm = names[pi] || '';
  if (!moved) {
    box.classList.remove('hot');
    fill.style.transform = 'scaleX(0)';
    label.textContent = isTouch ? 'STEER INTO A PORTAL · OR HOLD AN ANSWER' : 'STEER INTO A PORTAL · OR PRESS 1/2/3 · OR CLICK';
    return;
  }
  fill.style.transform = 'scaleX(' + clamp(t / 1.1, 0, 1).toFixed(3) + ')';
  box.classList.toggle('hot', t > 0.55);
  label.textContent = 'LOCKING ' + nm + ' — ' + Math.max(0, 1.1 - t).toFixed(1) + 's';
}

function hideQuestion() {
  /* a pending hold must never survive the card going away */
  if (holdState) cancelHold();
  G.asked = null;
  if (dom.qconfirm) dom.qconfirm.classList.remove('on');
  dom.qcard.classList.remove('on');
  dom.deck.className = '';
  dom.deck.innerHTML = '';
  G.tsTarget = 1;
}

function chooseAnswer(i) {
  if (G.state !== 'playing' || !G.asked || G.asked.resolved) return;
  const gate = G.asked;
  if (i == null) { resolveGate(gate, false, -1, true); return; }
  resolveGate(gate, i === gate.present.correctIdx, i, false);
}

function resolveGate(gate, correct, chosen, timeout) {
  if (gate.resolved) return;
  gate.resolved = true;
  gate.correct = correct;
  gate.chosen = chosen;
  G.gatesAnswered++;
  const p = gate.present;
  const pr = proj(gate.z);
  const lanes = gateLanes(p.opts.length);
  const px = laneX(lanes[p.correctIdx], pr.k);
  const py = pr.y;

  dom.qcard.classList.remove('on');   // make room for the explanation toast
  const btns = [...dom.deck.children];
  btns.forEach((b, i) => {
    b.classList.add('dim');
    if (i === p.correctIdx) b.classList.add('good');
    if (!correct && i === chosen) b.classList.add('bad');
    b.classList.remove('sel');
  });

  if (correct) {
    const cl = gateLanes(p.opts.length)[p.correctIdx];
    if (cl != null) { G.lane = cl; G.glideT = 0.55; }
    G.stamina = clamp(G.stamina + 8, 0, 100);
    renderHearts();
    G.correctCount++; G.streak++; G.bestStreak = Math.max(G.bestStreak, G.streak);
    /* finish-line progress: this item is permanently cleared for the run */
    const qi = p.qIndex;
    if (qi != null && !G.cleared[qi]) {
      G.cleared[qi] = true;
      G.clearedCount++;
      const mi = G.missed.indexOf(qi);
      if (mi >= 0) G.missed.splice(mi, 1);
    }
    G.mult = Math.min(8, G.mult + 0.25);
    const pts = Math.round(100 * G.mult);
    G.score += pts;
    addText(px, py - 20, '+' + pts, '#a3e635', 22);
    burst(px, py, 26, ['#a3e635', '#d9f99d', '#22d3ee', '#ffffff'], 300, 0.9);
    ring(px, py, '#a3e635');
    AudioSys.correct();
    if (G.streak > 0 && G.streak % 5 === 0) {
      const bonus = 250 * (G.streak / 5);
      G.score += bonus;
      addText(cx, playerY - 70, 'STREAK ×' + G.streak + '  +' + bonus, '#fbbf24', 20);
      burst(cx, playerY - 40, 30, ['#fbbf24', '#fde68a', '#a3e635'], 340, 0.9);
      AudioSys.high();
    }
    const left = G.targetCount - G.clearedCount;
    showToast('good', 'GATE CLEARED', left > 0 ? left + ' to go · ' + p.q.why : p.q.why, 2.4);
    G.resolveWait = 0.72;
  } else {
    G.streak = 0; G.mult = 1;
    /* wrong answer → the item goes back into the deck; the run cannot finish
       until it is answered correctly (EXIT ANYWAY is always available) */
    if (p.qIndex != null) queueMissed(p.qIndex);
    if (G.wrongLog.every(w => w.q !== p.q.q)) {
      G.wrongLog.push({ q: p.q.q, correct: p.correctText, why: p.q.why });
    }
    if (!timeout) {
      const wpx = laneX(lanes[chosen], pr.k);
      burst(wpx, py, 22, ['#f43f5e', '#fb7185', '#ffffff'], 260, 0.8);
    }
    G.stamina = clamp(G.stamina - 18, 0, 100);
    G.invuln = 1.6;
    G.shakeT = 0.42; G.shakeMag = 12;
    G.flash = 0.7; G.flashColor = '244,63,94';
    G.resolveWait = 1.15;
    AudioSys.wrong();
    showToast('bad', timeout ? 'TIMEOUT — 408' : 'WRONG GATE — 4xx', 'Correct: ' + p.correctText + ' — ' + p.q.why, 3);
    renderHearts();
  }
  updateHUD();
  /* finish line — every item in the chosen set is now cleared */
  if (isRunComplete()) triggerFinish();
}

/* called once the last question is cleared: a short victory beat, then the
   finish screen */
function triggerFinish() {
  if (G.runCleared) return;
  G.runCleared = true;
  G.finishAt = G.time + 1.05;
}

/* ---------------- entities ---------------- */
function spawnEntity(kind, lane, z) {
  if (kind === 'bit') {
    G.entities.push({ kind, lane, z, spin: rnd(0, 6.28), hue: 0 });
  } else if (kind === 'hazard') {
    const codes = ['404', '500', '403', '409', '401', '422', '413'];
    G.entities.push({ kind, lane, z, code: pick(codes), jit: rnd(0, 6.28), spin: rnd(-0.3, 0.3) });
  } else if (kind === 'gate') {
    if (isRunComplete()) return false;      // finish line reached — no more gates
    const idx = nextQuestionIndex();
    if (idx == null) return false;          // nothing left to ask
    const q = QUESTIONS[idx];
    const present = prepareGate(q);
    present.qIndex = idx;
    const qt = questionTime(present);
    G.entities.push({ kind, lane: 1, z, present, asked: false, resolved: false, t: qt, tMax: qt, spin: 0 });
    G.gatesSpawned++;
    return true;
  }
  return false;
}

function gateBlockedAt(z, margin) {
  return G.entities.some(e => e.kind === 'gate' && Math.abs(e.z - z) < margin);
}
function laneHasGate(lane, z, margin) {
  return G.entities.some(e => e.kind === 'gate' && e.lane === lane && Math.abs(e.z - z) < margin);
}

function spawnWave(initial) {
  const d = Math.min(10, G.gatesAnswered);
  const z0 = DRAW_DIST * 0.99;
  if (gateBlockedAt(z0, 700)) return;
  const lanes = shuffle([0, 1, 2]);
  const roll = Math.random();
  if (initial || roll < 0.34) {
    // data bit trail
    const count = rndInt(1, 2);
    for (let c = 0; c < count; c++) {
      const lane = lanes[c];
      if (laneHasGate(lane, z0, 500)) continue;
      const n = rndInt(2, 3);
      for (let i = 0; i < n; i++) spawnEntity('bit', lane, z0 + i * 110);
    }
  } else if (roll < 0.68) {
    // hazard row
    const n = d < 3 ? 1 : (Math.random() < 0.35 + d * 0.03 ? 2 : 1);
    for (let i = 0; i < n; i++) {
      const lane = lanes[i];
      if (laneHasGate(lane, z0, 500)) continue;
      spawnEntity('hazard', lane, z0 + i * 26);
    }
  } else if (roll < 0.86) {
    // mixed
    const bitLane = lanes[0], hzLane = lanes[1];
    if (!laneHasGate(bitLane, z0, 500)) { for (let i = 0; i < 3; i++) spawnEntity('bit', bitLane, z0 + i * 105); }
    if (!laneHasGate(hzLane, z0, 500)) spawnEntity('hazard', hzLane, z0 + 160);
  } else {
    // slalom: hazards staggered
    const gap = Math.max(300, 440 - d * 12);
    for (let i = 0; i < 3; i++) {
      const lane = lanes[i % 3];
      if (!laneHasGate(lane, z0 + i * gap, 420)) spawnEntity('hazard', lane, z0 + i * gap);
    }
  }
}

/* ---------------- fx ---------------- */
const MAX_PARTICLES = 300;
function burst(x, y, n, colors, speed = 260, life = 0.8) {
  const perfLite = reduceMotion || (isTouch && Math.min(window.innerWidth, window.innerHeight) < 820);
  const count = perfLite ? Math.ceil(n / 2) : n;
  for (let i = 0; i < count; i++) {
    if (G.particles.length >= MAX_PARTICLES) break;
    const a = rnd(0, Math.PI * 2), sp = rnd(speed * 0.2, speed);
    G.particles.push({
      x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
      life: rnd(life * 0.5, life), max: life, size: rnd(1.6, 4.2),
      color: pick(colors), grav: rnd(120, 340), drag: rnd(1.5, 3.2), glow: true
    });
  }
}
function spark(x, y, color) {
  if (G.particles.length >= MAX_PARTICLES) return;
  G.particles.push({ x: x + rnd(-6, 6), y: y + rnd(-4, 8), vx: rnd(-30, 30), vy: rnd(30, 110), life: rnd(0.2, 0.45), max: 0.45, size: rnd(1, 2.6), color, grav: 40, drag: 2, glow: true });
}
function addText(x, y, txt, color, size = 18) {
  G.texts.push({ x, y, txt, color, size, life: 1, max: 1, vy: -64 });
}
function ring(x, y, color) { G.rings.push({ x, y, r: 8, life: 0.6, max: 0.6, color }); }
function shake(mag, t = 0.35) { G.shakeT = Math.max(G.shakeT, t); G.shakeMag = Math.max(G.shakeMag, mag); }

/* ---------------- collisions ---------------- */
const HIT_WINDOW = 40;
function collectBit(e) {
  G.bits++; G.bitStreak++;
  G.mult = Math.min(8, G.mult + 0.01);
  const pts = Math.round(8 * G.mult);
  G.score += pts;
  const pr = proj(e.z);
  const x = laneX(e.lane, pr.k);
  burst(x, pr.y, 7, ['#a3e635', '#d9f99d', '#22d3ee'], 180, 0.5);
  addText(x, pr.y - 10, '+' + pts, '#d9f99d', 13);
  AudioSys.pickup(G.bitStreak);
  if (G.bitStreak % 8 === 0) {
    G.mult = Math.min(8, G.mult + 0.2);
    addText(cx, playerY - 46, 'COMBO ×' + G.mult.toFixed(1), '#22d3ee', 16);
    AudioSys.level();
  }
  updateHUD();
}
function hitHazard(e) {
  if (G.invuln > 0 || G.asked) { return; }
  G.stamina = clamp(G.stamina - 11, 0, 100);
  G.invuln = 1.8; G.streak = 0; G.bitStreak = 0; G.mult = 1;
  /* running into an error block costs points, not just stamina. The penalty
     scales a little with the multiplier you were carrying, so a hot streak is
     worth protecting. Score never drops below zero. */
  const penalty = Math.round(HAZARD_PENALTY * (1 + (G.mult - 1) * 0.35));
  const before = Math.round(G.displayScore);
  G.score = Math.max(0, G.score - penalty);
  const lost = Math.max(0, before - Math.round(G.score));
  G.shakeT = 0.5; G.shakeMag = 16; G.flash = 0.8; G.flashColor = '244,63,94';
  const pr = proj(e.z);
  const hx = laneX(e.lane, pr.k);
  burst(hx, pr.y, 26, ['#f43f5e', '#fb7185', '#fbbf24', '#ffffff'], 360, 0.9);
  addText(hx, pr.y - 24, e.code + '  −' + lost, '#f43f5e', 21);
  AudioSys.crash();
  renderHearts(); updateHUD();
}

/* ---------------- update ---------------- */
function update(dt, rdt) {
  G.time += dt;
  G.timeScale = lerp(G.timeScale, G.tsTarget, Math.min(1, rdt * 9));
  const ts = G.timeScale;

  // toast timer (real time)
  if (toastTimer > 0) { toastTimer -= rdt; if (toastTimer <= 0) hideToast(); }

  // pending resolution close
  if (G.resolveWait > 0) {
    G.resolveWait -= rdt / Math.max(0.25, ts);
    if (G.resolveWait <= 0) {
      hideQuestion();
      G.activeGate = null;
    }
  }

  if (G.state !== 'playing') { updateParticles(rdt * 0.6); G.shakeT = Math.max(0, G.shakeT - rdt * 2); return; }

  // finish line reached — let the toast land, then close the run
  if (G.runCleared && G.finishAt && G.time >= G.finishAt) {
    G.finishAt = 0;
    endRun(true);
    return;
  }

  // speed
  const boosting = (G.boost || G.boostPulse > 0) && !G.asked;
  const braking = (G.brake || G.brakePulse > 0) && !G.asked;
  G.boostPulse = Math.max(0, G.boostPulse - rdt);
  G.brakePulse = Math.max(0, G.brakePulse - rdt);
  const startBoost = window.__FORCE_SPEED || 0;
  const targetSpeed = Math.min(MAX_SPEED, BASE_SPEED + startBoost + G.elapsed * 5.2) * (boosting ? 1.52 : braking ? 0.58 : 1);
  G.speed = lerp(G.speed, targetSpeed, Math.min(1, rdt * 3.4));
  G.speedVis = lerp(G.speedVis, G.speed / BASE_SPEED, Math.min(1, rdt * 6));
  G.elapsed += ts * rdt;

  const move = G.speed * ts * rdt;
  G.dist += move;
  G.score += move * 0.022 * G.mult;
  G.displayScore = lerp(G.displayScore, G.score, Math.min(1, rdt * 10));

  // lane visual (slower, deliberate glide right after a correct answer)
  G.glideT = Math.max(0, (G.glideT || 0) - rdt);
  G.laneV = lerp(G.laneV, G.lane, Math.min(1, rdt * (G.glideT > 0 ? 7 : 16)));

  // invuln
  G.invuln = Math.max(0, G.invuln - rdt);

  // endless stamina: slow passive recharge, tier badge, critical warning
  G.stamina = clamp(G.stamina + rdt * 1.6, 0, 100);
  const lvl = G.stamina >= 66 ? 3 : G.stamina >= 33 ? 2 : 1;
  if (lvl !== G.staminaLevel) { G.staminaLevel = lvl; renderHearts(); }
  if (G.stamina < 18 && G.time - (G.criticalAt || 0) > 9) {
    G.criticalAt = G.time;
    showToast('bad', 'PACKET CRITICAL', 'Stamina low — clear gates and grab bits to recharge. Stamina never ends the run, but your multiplier suffers.', 2.6);
    AudioSys.tone(140, 0.3, 'sawtooth', 0.2, 0, 100);
  }
  renderStaminaBar();

  // movement of entities
  const ents = G.entities;
  for (let i = ents.length - 1; i >= 0; i--) {
    const e = ents[i];
    // a gate waiting for an answer holds its position so the portals stay reachable
    const holding = e.kind === 'gate' && e.asked && !e.resolved && e.z <= ASK_Z && e.z > PLAYER_Z - 120;
    if (!holding) e.z -= move;

    if (e.kind === 'gate') {
      if (!e.asked && e.z <= ASK_Z && e.z > 0) {
        if (!G.asked) { spawnAskFor(e); }
      }
      // steering: committing to a portal lane answers the gate.
      // In the middle lane you must hold still for a moment; moving into a side
      // portal counts as soon as you commit to that lane.
      if (e.asked && !e.resolved && G.asked === e && e.z <= ASK_Z && e.z > PLAYER_Z - 40) {
        const lanes = gateLanes(e.present.opts.length);
        const pi = lanes.indexOf(G.lane);
        if (pi >= 0) {
          if (!e.steer) e.steer = { lane: (G.answerLane != null ? G.answerLane : G.lane), t: 0, moved: false };
          if (e.steer.lane !== G.lane) { e.steer.lane = G.lane; e.steer.t = 0; e.steer.moved = true; }
          e.steer.t += Math.min(rdt, 0.1);
          const need = 1.1;
          if (e.steer.moved && e.steer.t >= need) {
            resolveGate(e, pi === e.present.correctIdx, pi, false);
          }
        }
      }
      if (e.resolved && e.z < PLAYER_Z - 120) {
        ents.splice(i, 1);
      } else if (e.z < -200) {
        /* a gate that drifted past without ever being asked still has to come
           back, otherwise its question is lost and the set can never complete */
        if (!e.resolved && !G.cleared[e.present.qIndex]) queueMissed(e.present.qIndex);
        ents.splice(i, 1);
      }
      continue;
    }

    if (e.z < PLAYER_Z - 130) { ents.splice(i, 1); continue; }

    if (Math.abs(e.z - PLAYER_Z) < HIT_WINDOW && Math.round(G.lane) === e.lane) {
      if (e.kind === 'bit') { collectBit(e); ents.splice(i, 1); continue; }
      if (e.kind === 'hazard') {
        if (G.invuln <= 0 && !G.asked) { hitHazard(e); }
        if (G.invuln > 0) {} // let it pass
        ents.splice(i, 1); continue;
      }
    }
  }

  // spawn waves
  if (G.dist >= G.nextWaveAt) {
    const gap = Math.max(330, 560 - G.gatesAnswered * 18);
    G.nextWaveAt = G.dist + gap * rnd(0.82, 1.2);
    if (!G.asked) spawnWave(false);
  }
  // spawn gates
  if (G.dist >= G.nextGateAt) {
    G.nextGateAt = G.dist + rnd(2050, 2450);
    if (!G.asked && !G.entities.some(e => e.kind === 'gate' && !e.resolved && e.z > ASK_Z)) {
      spawnEntity('gate', 1, DRAW_DIST * 0.995);
    }
  }

  // player emitter
  if (!reduceMotion) {
    const px = laneX(G.laneV, 1);
    if (Math.random() < 0.9) spark(px + rnd(-9, 9), playerY + 16, boosting ? '#67e8f9' : '#22d3ee');
  }

  updateParticles(rdt);
  G.shakeT = Math.max(0, G.shakeT - rdt * 2.2);
  G.flash = Math.max(0, G.flash - rdt * 2.4);

  // question countdown + steer confirmation meter
  if (G.asked && !G.asked.resolved) {
    /* real seconds, capped so a single long frame (tab switch, GC pause,
       device hiccup) can never eat a chunk of the reading clock */
    G.asked.t -= Math.min(rdt, 0.1);
    const f = clamp(G.asked.t / (G.asked.tMax || QUESTION_TIME), 0, 1);
    dom.qbar.style.transform = 'scaleX(' + f.toFixed(3) + ')';
    if (f < 0.32) dom.qbar.style.filter = 'hue-rotate(-70deg) saturate(1.6)';
    else dom.qbar.style.filter = '';
    updateConfirmMeter();
    if (G.asked.t <= 0) chooseAnswer(null);
  }
  updateHUD();
}

function spawnAskFor(gate) {
  // ensure presentation is fresh (options order kept from spawn)
  showQuestion(gate);
}

function updateParticles(rdt) {
  const ps = G.particles;
  for (let i = ps.length - 1; i >= 0; i--) {
    const p = ps[i];
    p.life -= rdt;
    if (p.life <= 0) { ps.splice(i, 1); continue; }
    p.vy += p.grav * rdt;
    p.vx -= p.vx * p.drag * rdt;
    p.vy -= p.vy * p.drag * rdt * 0.4;
    p.x += p.vx * rdt; p.y += p.vy * rdt;
  }
  for (let i = G.texts.length - 1; i >= 0; i--) {
    const t = G.texts[i];
    t.life -= rdt * 1.1;
    t.y += t.vy * rdt;
    t.vy *= (1 - rdt * 2.2);
    if (t.life <= 0) G.texts.splice(i, 1);
  }
  for (let i = G.rings.length - 1; i >= 0; i--) {
    const r = G.rings[i];
    r.life -= rdt;
    r.r += 260 * rdt;
    if (r.life <= 0) G.rings.splice(i, 1);
  }
}

/* ---------------- render ---------------- */
function drawBackground() {
  // sky
  const sky = ctx.createLinearGradient(0, 0, 0, horizon + 30);
  sky.addColorStop(0, '#04060f');
  sky.addColorStop(0.62, '#081126');
  sky.addColorStop(1, '#101d3c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizon + 34);

  // stars
  const tt = G.time;
  ctx.fillStyle = '#cfe8ff';
  for (const s of stars) {
    const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(tt * s.sp * 2 + s.tw));
    ctx.globalAlpha = a * 0.8;
    ctx.fillRect(s.x, s.y, s.r, s.r);
  }
  ctx.globalAlpha = 1;

  // sun
  const sunR = Math.min(W * 0.19, 128);
  const sunY = horizon + 18;
  const sg = ctx.createLinearGradient(cx - sunR, sunY - sunR, cx + sunR, sunY + sunR);
  sg.addColorStop(0, '#f472b6');
  sg.addColorStop(0.5, '#c084fc');
  sg.addColorStop(1, '#22d3ee');
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.beginPath(); ctx.arc(cx, sunY, sunR, Math.PI, 0); ctx.closePath();
  ctx.fillStyle = sg; ctx.fill();
  // scan cuts
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6; i++) {
    const yy = sunY - sunR * 0.18 - i * sunR * 0.15;
    ctx.fillRect(cx - sunR, yy, sunR * 2, 2 + i * 1.7);
  }
  ctx.restore();
  // glow
  const gl = ctx.createRadialGradient(cx, sunY, 0, cx, sunY, sunR * 2.4);
  gl.addColorStop(0, 'rgba(167,139,250,0.16)');
  gl.addColorStop(1, 'rgba(167,139,250,0)');
  ctx.fillStyle = gl;
  ctx.fillRect(cx - sunR * 2.4, sunY - sunR * 2.4, sunR * 4.8, sunR * 4.8);

  // ridges
  const drawRidge = (pts, fill, edge) => {
    ctx.beginPath();
    ctx.moveTo(0, horizon + 20);
    pts.forEach(p => ctx.lineTo(p[0], p[1]));
    ctx.lineTo(W, horizon + 20);
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.beginPath();
    pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.strokeStyle = edge; ctx.lineWidth = 1; ctx.globalAlpha = 0.4; ctx.stroke(); ctx.globalAlpha = 1;
  };
  drawRidge(ridgeA, '#070d1e', 'rgba(34,211,238,0.5)');
  drawRidge(ridgeB, '#050914', 'rgba(167,139,250,0.35)');

  // horizon line
  const hg = ctx.createLinearGradient(0, horizon - 2, 0, horizon + 12);
  hg.addColorStop(0, 'rgba(34,211,238,0)');
  hg.addColorStop(0.5, 'rgba(34,211,238,0.55)');
  hg.addColorStop(1, 'rgba(34,211,238,0)');
  ctx.fillStyle = hg;
  ctx.fillRect(0, horizon - 2, W, 14);

  // ground
  const gg = ctx.createLinearGradient(0, horizon, 0, H);
  gg.addColorStop(0, '#060b18');
  gg.addColorStop(1, '#04070f');
  ctx.fillStyle = gg;
  ctx.fillRect(0, horizon, W, H - horizon);

  // distant grid
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = 'rgba(34,211,238,0.22)';
  ctx.lineWidth = 1;
  for (let i = -14; i <= 14; i++) {
    ctx.beginPath();
    ctx.moveTo(cx + i * 14, horizon);
    ctx.lineTo(cx + i * W * 0.075, H);
    ctx.stroke();
  }
  ctx.restore();
}

function drawRoad() {
  const kEdge = 0.055;
  const lx = cx - roadW / 2, rx = cx + roadW / 2;
  const hlx = cx - roadW * kEdge, hrx = cx + roadW * kEdge;

  // road surface
  const rg = ctx.createLinearGradient(0, horizon, 0, H);
  rg.addColorStop(0, 'rgba(18,30,56,0.55)');
  rg.addColorStop(1, 'rgba(10,17,34,0.92)');
  ctx.beginPath();
  ctx.moveTo(hlx, horizon); ctx.lineTo(hrx, horizon);
  ctx.lineTo(rx, H); ctx.lineTo(lx, H); ctx.closePath();
  ctx.fillStyle = rg; ctx.fill();

  // lane gutters
  ctx.strokeStyle = 'rgba(120,190,255,0.10)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 3; i++) {
    const bx = cx + (i - 1.5) * laneW;
    const hx = cx + (i - 1.5) * roadW * kEdge;
    ctx.beginPath(); ctx.moveTo(hx, horizon); ctx.lineTo(bx, H); ctx.stroke();
  }

  // rungs (moving)
  const gap = 150;
  const phase = G.dist % gap;
  ctx.save();
  for (let z = 0; z <= DRAW_DIST + gap; z += gap) {
    const zz = z - phase;
    if (zz < 34) continue;
    const pr = proj(zz);
    const w = (roadW * pr.k) / 2;
    const a = 0.05 + 0.22 * pr.k;
    ctx.strokeStyle = 'rgba(120,220,255,' + a.toFixed(3) + ')';
    ctx.lineWidth = 1 + pr.k * 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - w, pr.y); ctx.lineTo(cx + w, pr.y);
    ctx.stroke();
  }
  ctx.restore();

  // edges glow
  const edge = (bx, hx) => {
    const g = ctx.createLinearGradient(0, horizon, 0, H);
    g.addColorStop(0, 'rgba(34,211,238,0)');
    g.addColorStop(0.4, 'rgba(34,211,238,0.45)');
    g.addColorStop(1, 'rgba(34,211,238,0.9)');
    ctx.strokeStyle = g; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(hx, horizon); ctx.lineTo(bx, H); ctx.stroke();
  };
  edge(lx, hlx); edge(rx, hrx);

  // pylons
  for (let i = 0; i < 8; i++) {
    const base = Math.floor(G.dist / 460) * 460;
    const zz = base + i * 460 - G.dist + 160;
    if (zz < 0 || zz > DRAW_DIST) continue;
    const pr = proj(zz);
    const w = (roadW * 0.5) * pr.k + 26 * pr.k;
    const hgt = (26 + 60 * pr.k);
    [-1, 1].forEach(side => {
      const x = cx + side * w;
      ctx.fillStyle = 'rgba(15,26,48,0.9)';
      ctx.fillRect(x - 2 * pr.k, pr.y - hgt, 4 * pr.k, hgt);
      ctx.fillStyle = side < 0 ? 'rgba(34,211,238,0.9)' : 'rgba(167,139,250,0.9)';
      ctx.beginPath(); ctx.arc(x, pr.y - hgt, 2.6 * pr.k + 0.7, 0, 6.283); ctx.fill();
    });
  }
}

function drawBit(e) {
  const pr = proj(e.z);
  const x = laneX(e.lane, pr.k);
  const s = 15 * pr.sc;
  const pulse = 0.85 + 0.15 * Math.sin(G.time * 6 + e.spin);
  ctx.save();
  ctx.translate(x, pr.y);
  ctx.rotate(Math.PI / 4 + Math.sin(G.time * 2 + e.spin) * 0.25);
  const g = ctx.createLinearGradient(-s, -s, s, s);
  g.addColorStop(0, '#d9f99d');
  g.addColorStop(0.55, '#a3e635');
  g.addColorStop(1, '#22d3ee');
  ctx.globalAlpha = 0.25 * pulse;
  ctx.fillStyle = '#a3e635';
  ctx.fillRect(-s * 1.9, -s * 1.9, s * 3.8, s * 3.8);
  ctx.globalAlpha = 1;
  ctx.fillStyle = g;
  ctx.fillRect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1;
  ctx.strokeRect(-s * 0.8, -s * 0.8, s * 1.6, s * 1.6);
  ctx.restore();
}

function drawHazard(e) {
  const pr = proj(e.z);
  const x = laneX(e.lane, pr.k) + Math.sin(G.time * 7 + e.jit) * 1.6 * pr.k;
  const s = 21 * pr.sc;
  ctx.save();
  ctx.translate(x, pr.y);
  ctx.rotate(Math.sin(G.time * 3 + e.jit) * 0.04 + e.spin * 0.1);
  // warning glow
  ctx.globalAlpha = 0.16 + 0.05 * Math.sin(G.time * 8 + e.jit);
  ctx.fillStyle = '#f43f5e';
  ctx.fillRect(-s * 1.35, -s * 1.35, s * 2.7, s * 2.7);
  ctx.globalAlpha = 1;
  // block
  const g = ctx.createLinearGradient(0, -s, 0, s);
  g.addColorStop(0, '#3a1020');
  g.addColorStop(1, '#1a0812');
  ctx.fillStyle = g;
  roundRect(-s, -s * 0.86, s * 2, s * 1.72, s * 0.25);
  ctx.fill();
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = Math.max(1, 2.2 * pr.sc);
  ctx.stroke();
  // stripes
  ctx.save();
  ctx.beginPath(); roundRect(-s, -s * 0.86, s * 2, s * 1.72, s * 0.25); ctx.clip();
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = s * 0.32;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.moveTo(-s + i * s * 0.6, s); ctx.lineTo(-s + i * s * 0.6 + s * 1.2, -s);
    ctx.stroke();
  }
  ctx.restore();
  // code text
  if (s > 6) {
    ctx.fillStyle = '#ffe4e6';
    ctx.font = '700 ' + Math.max(7, Math.round(s * 0.78)) + 'px ui-monospace, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(e.code, 0, 0.5);
  }
  ctx.restore();
}

const _wrapCache = Object.create(null);
/* Wrap text to a pixel width using the live canvas context.
   maxW is quantised so the cache stays small while the gate scales. */
function wrapText(text, maxW, font) {
  const qw = Math.max(8, Math.floor(maxW / 8) * 8);
  const key = font + '|' + qw + '|' + text;
  if (_wrapCache[key]) return _wrapCache[key];
  ctx.save();
  ctx.font = font;
  // split on spaces, then hard-break any single word wider than the portal
  const raw = String(text).split(/\s+/);
  const words = [];
  for (let i = 0; i < raw.length; i++) {
    const wd = raw[i];
    if (ctx.measureText(wd).width <= qw) { words.push(wd); continue; }
    let chunk = '';
    for (let c = 0; c < wd.length; c++) {
      const test = chunk + wd[c];
      if (ctx.measureText(test).width > qw && chunk) { words.push(chunk); chunk = wd[c]; }
      else chunk = test;
    }
    if (chunk) words.push(chunk);
  }
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const test = line ? line + ' ' + words[i] : words[i];
    if (ctx.measureText(test).width > qw && line) {
      lines.push(line);
      line = words[i];
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  // keep it inside the portal: at most three lines, cut at a word boundary
  let out = lines;
  if (out.length > 3) {
    out = out.slice(0, 3);
    let last = out[2];
    while (last.length > 1) {
      const cut = last.replace(/\s*\S*$/, '');
      last = cut || last.slice(0, -1);
      if (ctx.measureText(last + '…').width <= qw) break;
    }
    out[2] = last + '…';
  }
  ctx.restore();
  _wrapCache[key] = out;
  return out;
}

function drawGate(e) {
  const pr = proj(e.z);
  const n = e.present.opts.length;
  const lanes = gateLanes(n);
  const h = 100 * (0.42 + 0.58 * pr.k) * (e.asked && !e.resolved ? 1.26 : 1);
  const w = laneW * (0.5 + 0.5 * pr.k) * 0.86;
  const u = UNITS[e.present.q.u];
  const active = e.asked && !e.resolved;
  const fade = e.resolved ? clamp((e.z - (PLAYER_Z - 60)) / 330, 0, 1) : 1;
  if (fade <= 0.02) return;
  ctx.save();
  ctx.globalAlpha = fade;
  const y = pr.y;
  const pulse = 0.72 + 0.28 * Math.sin(G.time * 5);

  // gate cross-beam
  ctx.save();
  ctx.globalAlpha = active ? 0.5 : 0.28;
  ctx.strokeStyle = u.color;
  ctx.lineWidth = 1.2 + pr.k;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.moveTo(cx - laneW * pr.k - w, y); ctx.lineTo(cx + laneW * pr.k + w, y);
  ctx.stroke();
  ctx.restore();

  lanes.forEach((lane, i) => {
    const x = laneX(lane, pr.k);
    const isCorrect = e.resolved && e.correct && i === e.present.correctIdx;
    const isWrongPick = e.resolved && !e.correct && i === e.chosen;
    const isRightAnswer = e.resolved && i === e.present.correctIdx;
    let col = u.color;
    if (isRightAnswer) col = '#a3e635';
    else if (isWrongPick) col = '#f43f5e';

    ctx.save();
    ctx.translate(x, y);
    // glow
    ctx.globalAlpha = active ? 0.2 * pulse : 0.1;
    ctx.fillStyle = col;
    ctx.fillRect(-w * 0.72, -h * 0.72, w * 1.44, h * 1.44);
    ctx.globalAlpha = 1;
    // frame
    const gg = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    gg.addColorStop(0, 'rgba(10,20,40,0.9)');
    gg.addColorStop(1, 'rgba(6,10,22,0.96)');
    ctx.fillStyle = gg;
    roundRect(-w / 2, -h / 2, w, h, 9 * pr.k + 3);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = (active ? 2.6 : 1.6) * (0.5 + pr.k);
    ctx.stroke();
    // inner chevrons — only while idle or far away, never behind answer text
    const showChevrons = !active || pr.k < 0.2;
    if (showChevrons) {
      ctx.globalAlpha = active ? 0.5 : 0.2;
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      for (let q = 0; q < 3; q++) {
        const off = ((G.time * 26 + q * 18) % 54) - 27;
        ctx.beginPath();
        ctx.moveTo(-w * 0.36, off * pr.k);
        ctx.lineTo(0, (off - 9) * pr.k);
        ctx.lineTo(w * 0.36, off * pr.k);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // key / state
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (e.resolved) {
      ctx.fillStyle = isRightAnswer ? '#d9f99d' : (isWrongPick ? '#fecdd3' : 'rgba(200,220,255,0.35)');
      ctx.font = '800 ' + Math.max(11, Math.round(30 * (0.4 + 0.6 * pr.k))) + 'px ui-sans-serif, system-ui';
      ctx.fillText(isRightAnswer ? '✓' : (isWrongPick ? '✕' : '·'), 0, 0);
    } else {
      const numSize = Math.max(10, Math.round(26 * (0.4 + 0.6 * pr.k)));
      const label = active && pr.k > 0.2 ? String(e.present.opts[i] || '') : null;
      if (label) {
        // number badge at the top, answer text wrapped underneath
        ctx.fillStyle = 'rgba(220,235,255,0.82)';
        ctx.font = '800 ' + Math.round(numSize * 0.72) + 'px ui-monospace, monospace';
        ctx.fillText(String(i + 1), 0, -h * 0.3);
        // fit the answer inside the portal: the number sits at the top,
        // the text block must clear it and stay within the frame height
        const innerW = w * 0.78;
        const numH = Math.max(8, Math.round(Math.min(26, w / 3.6)) * 0.72);
        const textTop = -h * 0.3 + numH * 1.5;
        const availH = (h * 0.46) - (textTop - (-h * 0.3)) - 2;
        let fs = Math.min(14, Math.round(innerW / 5.6));
        let font = '700 ' + fs + 'px ui-sans-serif, system-ui, sans-serif';
        let lines = wrapText(label, innerW, font);
        // shrink until the block fits the height available
        while (fs > 7 && lines.length * fs * 1.14 > availH) {
          fs -= 1;
          font = '700 ' + fs + 'px ui-sans-serif, system-ui, sans-serif';
          lines = wrapText(label, w * 0.82, font);
        }
        ctx.save();
        ctx.beginPath();
        roundRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4, Math.max(3, 9 * pr.k));
        ctx.clip();
        ctx.font = font;
        ctx.fillStyle = '#ffffff';
        const lh = fs * 1.14;
        const blockH = lines.length * lh;
        let startY = textTop + fs;
        // centre the block in whatever room is left under the number
        const room = (h / 2) - 3 - textTop;
        if (blockH < room) startY = textTop + (room - blockH) / 2 + fs;
        lines.forEach((ln, li) => { ctx.fillText(ln, 0, startY + li * lh); });
        ctx.restore();
      } else {
        ctx.fillStyle = active ? '#ffffff' : 'rgba(220,235,255,0.7)';
        ctx.font = '800 ' + Math.max(11, Math.round(30 * (0.4 + 0.6 * pr.k))) + 'px ui-monospace, monospace';
        ctx.fillText(active ? String(i + 1) : '?', 0, -6 * pr.k);
        if (active && pr.k > 0.24) {
          ctx.fillStyle = 'rgba(220,235,255,0.6)';
          ctx.font = '700 ' + Math.max(6, Math.round(7.5 * (0.5 + pr.k))) + 'px ui-monospace, monospace';
          ctx.fillText('PORTAL', 0, h * 0.31);
        }
      }
    }
    ctx.restore();
  });
  ctx.restore();
}

function drawPlayer() {
  const x = laneX(G.laneV, 1);
  const y = playerY;
  const blink = G.invuln > 0 && Math.floor(G.time * 18) % 2 === 0;
  ctx.save();
  ctx.translate(x, y);
  const tilt = (G.lane - G.laneV) * 0.22;
  ctx.rotate(tilt);
  if (blink) ctx.globalAlpha = 0.45;

  // engine trail
  const boost = G.speed / BASE_SPEED > 1.15;
  const tl = boost ? 58 : 34;
  const tg = ctx.createLinearGradient(0, 12, 0, 12 + tl);
  tg.addColorStop(0, 'rgba(34,211,238,0.75)');
  tg.addColorStop(1, 'rgba(34,211,238,0)');
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.moveTo(-8, 12); ctx.lineTo(8, 12);
  ctx.lineTo(3, 12 + tl); ctx.lineTo(-3, 12 + tl);
  ctx.closePath(); ctx.fill();

  // glow
  const pg = ctx.createRadialGradient(0, 0, 2, 0, 0, 42);
  pg.addColorStop(0, 'rgba(34,211,238,0.4)');
  pg.addColorStop(1, 'rgba(34,211,238,0)');
  ctx.fillStyle = pg;
  ctx.fillRect(-44, -44, 88, 88);

  // body
  const g = ctx.createLinearGradient(0, -22, 0, 20);
  g.addColorStop(0, '#e0fbff');
  g.addColorStop(0.4, '#67e8f9');
  g.addColorStop(1, '#0891b2');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -26);
  ctx.lineTo(16, -8);
  ctx.lineTo(13, 14);
  ctx.lineTo(0, 20);
  ctx.lineTo(-13, 14);
  ctx.lineTo(-16, -8);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // core
  ctx.fillStyle = '#ffffff';
  ctx.beginPath(); ctx.arc(0, -3, 4.4, 0, 6.283); ctx.fill();
  ctx.globalAlpha = 0.5 + 0.4 * Math.sin(G.time * 9);
  ctx.fillStyle = '#22d3ee';
  ctx.beginPath(); ctx.arc(0, -3, 2.2, 0, 6.283); ctx.fill();
  ctx.restore();

  // speed arcs
  if (G.speed / BASE_SPEED > 1.2) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const yy = y + 40 + i * 34 + (G.time * 120 % 34);
      const spread = 60 + i * 16;
      ctx.beginPath(); ctx.moveTo(x - spread, yy); ctx.lineTo(x - spread + 14, yy - 10); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + spread, yy); ctx.lineTo(x + spread - 14, yy - 10); ctx.stroke();
    }
    ctx.restore();
  }
}

function drawParticles() {
  const ps = G.particles;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < ps.length; i++) {
    const p = ps[i];
    const a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    const s = p.size * (0.4 + a * 0.9);
    ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, 6.283); ctx.fill();
  }
  ctx.restore();

  // rings
  ctx.save();
  for (const r of G.rings) {
    const a = clamp(r.life / r.max, 0, 1);
    ctx.globalAlpha = a * 0.8;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 2.5 * a + 0.5;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, 6.283); ctx.stroke();
  }
  ctx.restore();

  // floating text
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const t of G.texts) {
    const a = clamp(t.life, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = t.color;
    ctx.font = '800 ' + t.size + 'px ui-sans-serif, system-ui';
    ctx.fillText(t.txt, t.x, t.y);
  }
  ctx.restore();
}

function render() {
  ctx.save();
  let sx = 0, sy = 0;
  if (G.shakeT > 0) {
    const m = G.shakeMag * G.shakeT * (reduceMotion ? 0.3 : 1);
    sx = rnd(-m, m); sy = rnd(-m, m);
    ctx.translate(sx, sy);
  }

  drawBackground();
  drawRoad();

  // entities depth-sorted
  const ents = G.entities.slice().sort((a, b) => b.z - a.z);
  for (const e of ents) {
    if (e.z < -100) continue;
    if (e.kind === 'bit') drawBit(e);
    else if (e.kind === 'hazard') drawHazard(e);
  }
  for (const e of ents) {
    if (e.kind === 'gate' && e.z >= PLAYER_Z - 8 && e.z > -150) drawGate(e);
  }

  if (G.state === 'playing' || G.state === 'paused') drawPlayer();
  // entities that have passed the avatar plane draw in front of it
  for (const e of ents) {
    if (e.z >= PLAYER_Z - 8 || e.z < -120) continue;
    if (e.kind === 'bit') drawBit(e);
    else if (e.kind === 'hazard') drawHazard(e);
    else if (e.kind === 'gate') drawGate(e);
  }
  drawParticles();
  ctx.restore();

  // flash overlay via DOM
  if (G.flash > 0.01) {
    dom.flash.style.opacity = (G.flash * 0.5).toFixed(3);
    dom.flash.style.background = 'rgba(' + G.flashColor + ',' + (G.flash * 0.35).toFixed(3) + ')';
  } else if (dom.flash.style.opacity !== '0') {
    dom.flash.style.opacity = '0';
  }
}

/* ---------------- loop ---------------- */
let lastT = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const rdt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
  lastT = t;
  if (G.state === 'paused' || G.state === 'pick') { return; }
  update(rdt, rdt);
  render();
}
requestAnimationFrame(t => { lastT = t; requestAnimationFrame(frame); });

/* ---------------- input ---------------- */
const keys = Object.create(null);
function moveLane(dir) {
  if (G.state !== 'playing') return;
  // lane changes are allowed while answering: steering into a portal IS an answer
  const nl = clamp(G.lane + dir, 0, 2);
  if (nl !== G.lane) { G.lane = nl; AudioSys.tone(360, 0.05, 'sine', 0.12); sparkBurstWall(); }
}
function sparkBurstWall() {
  const x = laneX(G.laneV, 1);
  burst(x, playerY + 10, 5, ['#22d3ee', '#a5f3fc'], 130, 0.32);
}

document.addEventListener('keydown', e => {
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    if (e.key === 'Enter') { e.target.blur(); commitScore(false); }
    return;
  }
  const k = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault();

  if (G.state === 'menu') {
    if (k === 'enter' || k === ' ') { e.preventDefault(); openRunPicker(); }
    return;
  }
  if (G.state === 'pick') {
    const opts = dom.runPick ? [...dom.runPick.querySelectorAll('.rp-opt')] : [];
    if (k === 'escape') { closeRunPicker(); return; }
    if (/^[1-7]$/.test(k)) { pickFocus(opts[parseInt(k, 10) - 1] && opts[parseInt(k, 10) - 1].dataset.focus); return; }
    if (k === 'arrowright' || k === 'arrowleft' || k === 'arrowdown' || k === 'arrowup') {
      if (!opts.length) return;
      let i = opts.indexOf(document.activeElement);
      if (i < 0) i = 0;
      const n = opts.length;
      const step = (k === 'arrowright' || k === 'arrowdown') ? 1 : -1;
      // the first option spans the full width, so treat it as its own row
      let next = (i + step + n) % n;
      opts[next].focus({ preventScroll: true });
    }
    return;
  }
  if (G.state === 'over') {
    if (k === 'r' || k === 'enter' || k === ' ') { e.preventDefault(); startRun(); }
    return;
  }
  if (G.state === 'paused') {
    if (k === 'p' || k === 'escape' || k === 'enter') resumeRun();
    if (k === 'q') { if (G.state === 'paused') G.state = 'playing'; endRun(false); }
    return;
  }
  if (G.state !== 'playing') return;

  if (G.asked && !G.asked.resolved && /^[1-3]$/.test(k)) {
    chooseAnswer(parseInt(k, 10) - 1);
    return;
  }
  if (k === 'arrowleft' || k === 'a') moveLane(-1);
  else if (k === 'arrowright' || k === 'd') moveLane(1);
  else if (k === 'arrowup' || k === 'w') G.boost = true;
  else if (k === 'arrowdown' || k === 's') G.brake = true;
  else if (k === 'p' || k === 'escape') pauseRun();
  else if (k === 'h') pauseRun();
});
document.addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  if (k === 'arrowup' || k === 'w') G.boost = false;
  if (k === 'arrowdown' || k === 's') G.brake = false;
});
window.addEventListener('blur', () => {
  G.boost = false; G.brake = false;
  if (G.state === 'playing') pauseRun();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && G.state === 'playing') pauseRun();
});

/* pointer / swipe on canvas */
let ptr = null;
cv.addEventListener('pointerdown', e => {
  if (G.state !== 'playing') return;
  ptr = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, id: e.pointerId };
  try { cv.setPointerCapture && cv.setPointerCapture(e.pointerId); } catch (err) {}
});
cv.addEventListener('pointermove', e => {
  if (!ptr || e.pointerId !== ptr.id) return;
  if (Math.abs(e.clientX - ptr.x) > 26 || Math.abs(e.clientY - ptr.y) > 26) ptr.moved = true;
});
cv.addEventListener('pointerup', e => {
  if (!ptr || e.pointerId !== ptr.id) return;
  const dx = e.clientX - ptr.x, dy = e.clientY - ptr.y;
  const dt = performance.now() - ptr.t;
  ptr = null;
  if (G.state !== 'playing') return;
  if (G.asked) return;
  if (Math.abs(dx) > 34 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    moveLane(dx > 0 ? 1 : -1);
  } else if (dy < -46) {
    G.boostPulse = 0.7; AudioSys.tone(420, 0.1, 'sine', 0.14, 0, 640);
  } else if (dy > 46) {
    G.brakePulse = 0.7; AudioSys.tone(300, 0.1, 'sine', 0.14, 0, 180);
  } else if (dt < 320 && !ptr) {
    // tap: steer toward the tapped half
    moveLane(e.clientX < W / 2 ? -1 : 1);
  }
});
cv.addEventListener('pointercancel', () => { ptr = null; });

/* touch buttons */
function bindHold(el, onDown, onUp) {
  if (!el) return;
  const down = e => { e.preventDefault(); AudioSys.init(); onDown(); };
  const up = e => { e.preventDefault(); onUp(); };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointerleave', up);
  el.addEventListener('pointercancel', up);
}
/* lane steering is swipe / tap on the canvas — no on-screen arrows */
/* boost / brake are swipe-up / swipe-down on the canvas (or W / S) */

/* ---------------- buttons ---------------- */
$('btnStart').addEventListener('click', () => { openRunPicker(); });
if ($('rpCancel')) $('rpCancel').addEventListener('click', () => { AudioSys.click(); closeRunPicker(); });
$('btnPause').addEventListener('click', () => { AudioSys.init(); AudioSys.click(); pauseRun(); });
$('btnResume').addEventListener('click', () => { AudioSys.click(); resumeRun(); });
if ($('btnPauseNotes')) $('btnPauseNotes').addEventListener('click', () => { openNotes('pause'); });
$('btnQuit').addEventListener('click', () => {
  AudioSys.click();
  if (G.state === 'paused') { G.state = 'playing'; }
  endRun(false);            /* progress screen + missed list, never silent */
});
/* the HUD exit button opens the pause card so the remaining count and the
   EXIT ANYWAY choice are both visible before anything is abandoned */
$('btnExit').addEventListener('click', () => { AudioSys.init(); AudioSys.click(); pauseRun(); });
$('btnRestart').addEventListener('click', () => { AudioSys.click(); hideAllScreens(); openRunPicker(); });
$('btnMenu').addEventListener('click', () => { AudioSys.click(); quitRun(); });
$('btnSaveScore').addEventListener('click', () => { AudioSys.init(); commitScore(false); });
$('nameInput').addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); commitScore(false); } });
$('btnHow').addEventListener('click', () => {
  AudioSys.click();
  $('howPanel').classList.toggle('hidden');
});
$('btnSound').addEventListener('click', () => { AudioSys.init(); AudioSys.setMuted(!AudioSys.muted); AudioSys.click(); });

function syncSoundButtons() {
  if (!dom.btnSound) return;
  const on = !AudioSys.muted;
  const icon = on
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.8 6.4a7.6 7.6 0 0 1 0 11.2"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z"/><path d="M17 9.5l5 5"/><path d="M22 9.5l-5 5"/></svg>';
  const label = dom.btnSound.querySelector('#soundLabel');
  if (label) { dom.btnSound.innerHTML = icon + '<span id="soundLabel">' + (on ? 'SOUND ON' : 'SOUND OFF') + '</span>'; }
  else dom.btnSound.innerHTML = icon;
  dom.btnSound.classList.toggle('off', !on);
  dom.btnSound.setAttribute('aria-label', on ? 'Mute sound' : 'Unmute sound');
}

/* ---------------- notes ---------------- */
/* NOTES now lives in notes-data.js, generated from the four handouts */


let notesFrom = 'menu';
function openNotes(from) {
  notesFrom = from;
  AudioSys.click();
  buildNoteTabs('WE1');
  showScreen('notes');
}
function buildNoteTabs(activeId) {
  dom.noteTabs.innerHTML = '';
  NOTES.forEach(n => {
    const b = document.createElement('button');
    b.className = 'tab' + (n.id === activeId ? ' on' : '');
    b.textContent = n.label;
    b.addEventListener('click', () => { AudioSys.click(); buildNoteTabs(n.id); });
    dom.noteTabs.appendChild(b);
  });
  const n = NOTES.find(x => x.id === activeId) || NOTES[0];
  dom.notesBody.innerHTML = '';
  /* count the reading load so the pane can show it and long units get a
     scroll container instead of overflowing the screen */
  const secs = n.sections || n.items || [];
  const stub = document.createElement('div');
  stub.className = 'notes-count';
  stub.textContent = secs.length + ' sections · straight from the handout';
  dom.notesBody.appendChild(stub);
  secs.forEach(([t, body]) => {
    const d = document.createElement('div');
    d.className = 'note';
    d.innerHTML = '<i></i><div><b class="ntitle">' + t + '</b>' + body + '</div>';
    d.querySelector('i').setAttribute('aria-hidden', 'true');
    dom.notesBody.appendChild(d);
  });
  n.sections.forEach(() => {});
  dom.notes.querySelector('.notes-title').textContent = n.title;
}
$('btnNotes').addEventListener('click', () => openNotes('menu'));
$('btnNotesClose').addEventListener('click', closeNotes);
$('btnNotesDone').addEventListener('click', closeNotes);
function closeNotes() {
  AudioSys.click();
  if (notesFrom === 'pause' && G.state === 'paused') { showScreen('pause'); }
  else if (notesFrom === 'over' && G.state === 'over') { showScreen('over'); }
  else { showScreen('menu'); G.state = 'menu'; }
}
if ($('btnOverNotes')) $('btnOverNotes').addEventListener('click', () => openNotes('over'));

/* ---------------- boot ---------------- */
loadFocus();
resize();
syncSoundButtons();
renderLeaderboard(dom.lbList, dom.lbSub, 5, -1);
showScreen('menu');
dom.hud.classList.add('hidden');

/* pause menu should keep canvas frozen; frame() skips update when paused */
/* run id for score identity */
G.runId = Date.now() + '-' + Math.random().toString(36).slice(2, 7);

/* allow re-binding name input on over screen */
dom.nameInput.addEventListener('input', () => {
  dom.nameInput.value = dom.nameInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
});

/* expose small debug hook for testing */
window.__PR = { G, startRun, pauseRun, resumeRun, chooseAnswer, endRun, getScores,
  openRunPicker, closeRunPicker, pickFocus, questionTime, poolIndices, FOCUS,
  resetProgress, isRunComplete, triggerFinish, view: QUESTIONS,
  gateFor: i => prepareGate(QUESTIONS[i]) };
window.__PRMsg = showToast;
})();
