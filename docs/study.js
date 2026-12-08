/* ============================================================
   PACKET RUNNER — study deck controller
   Flash cards for CPE 411 (Web Engineering) and CPE 408
   (Elective 4), Units 1–2. Known marks are saved locally.
   ============================================================ */
(function () {
'use strict';
if (!window.studyAll) return;

const $ = id => document.getElementById(id);
const ALL = window.studyAll();
const UNITS = window.STUDY_UNITS;
const COURSES = window.STUDY_COURSES;
const LS_KEY = 'pr_study_known_v1';

let focus = 'all';       // 'all' | 'WE' | 'E4'
let unitFilter = 'all';  // 'all' | unit id
let order = [];          // card objects in current order
let idx = 0;
let flipped = false;
let showKnown = false;   // when true: skip cards already marked known
let known = loadKnown();

/* ---- spaced repetition ---- */
const SRS = window.__SRS || null;
let mode = 'sprint';     // 'sprint' | 'full'
const SPRINT_MS = 5 * 60 * 1000;
let sprintEnd = 0;       // timestamp when the current sprint ends (0 = idle)
let sprintTimer = null;
let gradedThisSprint = 0;

function loadKnown() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) || '[]');
    return new Set(Array.isArray(raw) ? raw : []);
  } catch (e) { return new Set(); }
}
function saveKnown() {
  try { localStorage.setItem(LS_KEY, JSON.stringify([...known])); } catch (e) {}
}

/* ---------- deck building ---------- */
function pool() {
  return ALL.filter(c => {
    const u = UNITS[c.unit];
    if (focus !== 'all' && u.course !== focus) return false;
    if (unitFilter !== 'all' && c.unit !== unitFilter) return false;
    return true;
  });
}
function rebuild(keepId) {
  const base = pool();
  // Round-robin across units so a "mixed" deck alternates courses.
  const byUnit = {};
  base.forEach(c => { (byUnit[c.unit] = byUnit[c.unit] || []).push(c); });
  const unitIds = Object.keys(byUnit);
  const mixed = [];
  let more = true;
  while (more) {
    more = false;
    unitIds.forEach(u => {
      if (byUnit[u].length) { mixed.push(byUnit[u].shift()); more = true; }
    });
  }
  // Sprint mode puts the highest-yield cards first (overdue → new → later).
  if (mode === 'sprint' && SRS) {
    const db = SRS.load();
    order = SRS.orderSprint(mixed, db, Date.now());
  } else {
    order = mixed;
  }
  if (keepId) {
    const i = order.findIndex(c => c.id === keepId);
    idx = i >= 0 ? i : 0;
  } else idx = 0;
  if (idx >= order.length) idx = 0;
  flipped = false;
  render(true);
}

/* ---------- unit chips ---------- */
function renderUnitTabs() {
  const wrap = $('studyUnits');
  wrap.innerHTML = '';
  const units = Object.keys(UNITS).filter(u => focus === 'all' || UNITS[u].course === focus);
  const mk = (id, label, color, count) => {
    const b = document.createElement('button');
    b.className = 'tab' + (unitFilter === id ? ' on' : '');
    b.innerHTML = label + ' <span style="opacity:.6">' + count + '</span>';
    if (color && unitFilter === id) b.style.background = color;
    b.addEventListener('click', () => {
      unitFilter = id;
      renderUnitTabs();
      rebuild();
    });
    wrap.appendChild(b);
  };
  const totalCount = ALL.filter(c => focus === 'all' || UNITS[c.unit].course === focus).length;
  mk('all', 'ALL UNITS', null, totalCount);
  const SHORT = { WE1: 'U1 · FOUNDATIONS', WE2: 'U2 · PROCESS', E41: 'U1 · HTTP', E42: 'U2 · FORMS' };
  units.forEach(u => {
    const count = ALL.filter(c => c.unit === u).length;
    mk(u, SHORT[u] || UNITS[u].label.replace('Unit ', 'U'), UNITS[u].color, count);
  });
}

/* ---------- rendering ---------- */
function render() {
  const card = order[idx];
  if (!card) return;
  const u = UNITS[card.unit];
  const course = COURSES[u.course];
  $('fUnit').textContent = course.code + ' · ' + u.label.split('·')[0].trim();
  $('fUnit').style.color = u.color;
  $('bUnit').textContent = course.code + ' · ' + u.label.split('·')[0].trim();
  $('bUnit').style.color = u.color;
  $('fTag').textContent = (card.tag || 'concept').toUpperCase();
  const frontEl = $('fFront');
  /* .ftext is a flex box, so a bare text node plus inline children get laid out
     as separate flex items — that is what split sentences mid-phrase. Handing
     the markup down inside one element gives it a single inline formatting
     context, so it wraps like normal prose. */
  frontEl.innerHTML = '<span class="fwrap">' + card.front + '</span>';
  const flen = card.front.replace(/<[^>]+>/g, '').length;
  frontEl.style.fontSize = flen > 90 ? 'clamp(14px,3.1vw,18px)' : flen > 55 ? 'clamp(16px,3.4vw,20px)' : '';
  const backEl = $('fBack');
  backEl.innerHTML = '<div class="fbwrap">' + card.back + '</div>';
  backEl.classList.toggle('long', card.back.replace(/<[^>]+>/g, '').length > 300);
  $('studyCard').classList.toggle('flipped', flipped);
  $('studyCard').style.setProperty('--accent', u.color);

  const total = order.length;
  $('studyCount').textContent = (idx + 1) + ' / ' + total;
  const knownInDeck = order.filter(c => known.has(c.id)).length;
  $('studyProgFill').style.width = total ? Math.round((knownInDeck / total) * 100) + '%' : '0%';

  const isKnown = known.has(card.id);
  const kb = $('studyKnown');
  kb.classList.toggle('done', isKnown);
  $('studyKnownLabel').textContent = isKnown ? 'KNOWN ✓' : 'MARK AS KNOWN';

  // grading is only offered on the answer side of a sprint card
  const gb = $('gradeBar');
  if (gb) gb.classList.toggle('hidden', !(mode === 'sprint' && flipped));
  if (mode === 'sprint' && flipped && SRS) updateGradeHints(card);
  renderSprintHUD();
}

/* ---------- sprint HUD ---------- */
function fmtClock(ms) {
  if (ms < 0) ms = 0;
  const s = Math.ceil(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}
function renderSprintHUD() {
  const bar = $('sprintBar');
  if (!bar) return;
  bar.classList.toggle('hidden', mode !== 'sprint');
  if (mode !== 'sprint') return;

  const deck = pool();
  const db = SRS ? SRS.load() : {};
  const st = SRS ? SRS.stats(deck, db, Date.now()) : { due: 0, fresh: 0, learned: 0, total: 0 };
  const dueEl = $('spDue'), newEl = $('spNew'), timeEl = $('spTime');
  if (dueEl) {
    dueEl.textContent = st.due + (st.lapsing || 0);
    const wrap = dueEl.closest('.sstat');
    if (wrap) wrap.classList.toggle('warn', (st.due + (st.lapsing || 0)) > 0);
  }
  if (newEl) newEl.textContent = st.fresh;
  if (timeEl) {
    const left = sprintEnd ? sprintEnd - Date.now() : SPRINT_MS;
    timeEl.textContent = fmtClock(left);
    const wrap = timeEl.closest('.sstat');
    if (wrap) {
      wrap.classList.toggle('warn', sprintEnd > 0 && left < 90000);
      wrap.classList.toggle('crit', sprintEnd > 0 && left < 30000);
    }
  }
  // START is meaningless while a sprint is already running
  const sBtn = $('sprintStart');
  if (sBtn) {
    const running = sprintEnd > Date.now();
    sBtn.textContent = running ? 'RESTART 5-MIN' : 'START 5-MIN';
    sBtn.disabled = false;
  }
  // progress = share of this deck that is scheduled (seen at least once)
  const fill = $('sprintProgFill');
  if (fill) {
    const pct = st.total ? Math.round((st.seen / st.total) * 100) : 0;
    fill.style.width = pct + '%';
  }
  const line = $('streakLine');
  if (line) {
    const sk = SRS ? SRS.loadStreak() : { streak: 0, best: 0, today: 0 };
    const parts = [];
    if (sk.streak > 1) parts.push('<b>' + sk.streak + '-day streak</b>');
    else if (sk.streak === 1) parts.push('<b>1-day streak</b>');
    parts.push(st.learned + ' / ' + st.total + ' learned');
    if (gradedThisSprint) parts.push(gradedThisSprint + ' graded this sitting');
    line.innerHTML = parts.join(' · ');
  }
}

/* ---------- grading ---------- */
const NEXT_LABEL = ['1m', '1d', '3d', '7d'];
/* show what each grade would do to this specific card */
function updateGradeHints(card) {
  const db = SRS.load();
  const rec = db[card.id] || null;
  document.querySelectorAll('.gradebtn').forEach(btn => {
    const g = parseInt(btn.dataset.grade, 10);
    const i = btn.querySelector('i');
    if (!i) return;
    if (g === 0) { i.textContent = '1m'; return; }
    if (!rec || !rec.seen || (rec.reps | 0) === 0) { i.textContent = NEXT_LABEL[g]; return; }
    // preview the SM-2 step this card would take
    const mult = g === 1 ? Math.max(1.2, rec.ef - 0.3) : g === 3 ? rec.ef + 0.15 : rec.ef;
    const days = Math.max(1, Math.round(((rec.ivl || SRS.DAY_MS) * mult) / SRS.DAY_MS));
    i.textContent = days < 30 ? days + 'd' : Math.round(days / 30) + 'mo';
  });
}
function gradeCard(g) {
  const card = order[idx];
  if (!card || !SRS) return;
  const db = SRS.load();
  const before = db[card.id] ? db[card.id].reps | 0 : 0;
  const rec = SRS.grade(db, card.id, g, Date.now());
  SRS.save(db);
  gradedThisSprint++;
  SRS.touchStreak();

  // keep the same physical position by id, then advance
  const keepId = card.id;
  if (g === 0) {
    // show it again right away in the same sitting
    const i = order.findIndex(c => c.id === keepId);
    if (i >= 0) {
      order.splice(i, 1);
      order.splice(Math.min(i + 2, order.length), 0, card);
    }
  }
  if (window.AudioSys) try { g === 0 ? AudioSys.wrong() : AudioSys.click(); } catch (e) {}
  const at = order.findIndex(c => c.id === keepId);
  idx = (at >= 0 ? at : idx) + 1;
  if (idx >= order.length) idx = 0;
  flipped = false;
  render();
  bump();
}

function go(dir) {
  if (!order.length) return;
  idx = (idx + dir + order.length) % order.length;
  flipped = false;
  render();
  bump();
}
function flip() {
  flipped = !flipped;
  render();
  bump();
}
function bump() {
  const el = $('studyCard');
  el.style.transition = 'none';
  el.style.transform = 'scale(.985)';
  requestAnimationFrame(() => { el.style.transition = 'transform .16s ease'; el.style.transform = ''; });
}
function markKnown() {
  const card = order[idx];
  if (!card) return;
  if (known.has(card.id)) known.delete(card.id); else known.add(card.id);
  saveKnown();
  render();
  if (known.has(card.id)) setTimeout(() => go(1), 260);
}

/* ---------- open / close ---------- */
let from = 'menu';
function open(fromWhere, courseFocus) {
  from = fromWhere || 'menu';
  if (courseFocus) focus = courseFocus;
  unitFilter = 'all';
  if (mode === 'sprint' && !sprintEnd) startSprint();
  $('study').classList.remove('hidden');
  document.querySelectorAll('.screen').forEach(s => { if (s !== $('study')) s.classList.add('hidden'); });
  document.querySelectorAll('.sfilters .chip').forEach(c => c.classList.toggle('on', c.dataset.focus === focus));
  renderUnitTabs();
  rebuild();
  if (window.AudioSys) try { AudioSys.click(); } catch (e) {}
}
function close() {
  const study = $('study');
  stopSprint();
  study.classList.add('hidden');
  const showId = from === 'pause' ? 'pause' : from === 'over' ? 'over' : 'menu';
  const target = $(showId);
  if (target) target.classList.remove('hidden');
  if (window.AudioSys) try { AudioSys.click(); } catch (e) {}
}

/* ---------- sprint timer + modes ---------- */
function startSprint() {
  sprintEnd = Date.now() + SPRINT_MS;
  gradedThisSprint = 0;
  if (window.AudioSys) try { AudioSys.level(); } catch (e) {}
  if (sprintTimer) clearInterval(sprintTimer);
  sprintTimer = setInterval(() => {
    renderSprintHUD();
    if (sprintEnd && Date.now() >= sprintEnd) endSprint();
  }, 500);
  renderSprintHUD();
}
function endSprint() {
  if (sprintTimer) { clearInterval(sprintTimer); sprintTimer = null; }
  if (!sprintEnd) return;
  const mins = Math.round(SPRINT_MS / 60000);
  sprintEnd = 0;
  showSprintSummary(mins);
  renderSprintHUD();
}
function stopSprint(silent) {
  if (sprintTimer) { clearInterval(sprintTimer); sprintTimer = null; }
  sprintEnd = 0;
  if (!silent) renderSprintHUD();
}
function showSprintSummary(mins) {
  if (!$('toast')) return;
  const deck = pool();
  const db = SRS ? SRS.load() : {};
  const st = SRS ? SRS.stats(deck, db, Date.now()) : { learned: 0, total: 0, fresh: 0, due: 0 };
  const sk = SRS ? SRS.loadStreak() : { streak: 0 };
  const msg = gradedThisSprint + ' cards reviewed · ' + st.learned + '/' + st.total +
    ' learned · ' + st.due + ' still due' + (sk.streak > 1 ? ' · ' + sk.streak + '-day streak' : '');
  if (window.__PRMsg) window.__PRMsg('info', mins + '-MINUTE SPRINT DONE', msg, 4.5);
}
function setMode(m) {
  mode = m;
  const bs = $('modeSprint'), bf = $('modeFull');
  if (bs) { bs.classList.toggle('on', m === 'sprint'); bs.setAttribute('aria-selected', m === 'sprint'); }
  if (bf) { bf.classList.toggle('on', m === 'full'); bf.setAttribute('aria-selected', m === 'full'); }
  if (m === 'full') stopSprint(true);
  else if (!sprintEnd) startSprint();
  rebuild();
}

/* ---------- wiring ---------- */
$('btnStudy').addEventListener('click', () => open('menu'));
$('btnPauseStudy').addEventListener('click', () => open('pause'));
$('btnOverStudy').addEventListener('click', () => open('over'));
$('btnStudyClose').addEventListener('click', close);

document.querySelectorAll('.sfilters .chip').forEach(chip => {
  chip.addEventListener('click', () => {
    focus = chip.dataset.focus;
    document.querySelectorAll('.sfilters .chip').forEach(c => c.classList.toggle('on', c === chip));
    unitFilter = 'all';
    renderUnitTabs();
    rebuild();
    if (window.AudioSys) try { AudioSys.click(); } catch (e) {}
  });
});

/* mode buttons */
const bS = $('modeSprint'), bF = $('modeFull');
if (bS) bS.addEventListener('click', () => { if (window.AudioSys) try { AudioSys.click(); } catch (e) {} setMode('sprint'); });
if (bF) bF.addEventListener('click', () => { if (window.AudioSys) try { AudioSys.click(); } catch (e) {} setMode('full'); });

/* sprint controls */
const spStart = $('sprintStart'), spReset = $('sprintReset');
if (spStart) spStart.addEventListener('click', () => { startSprint(); });
if (spReset) spReset.addEventListener('click', () => {
  if (!SRS) return;
  SRS.reset(pool().map(c => c.id));
  known = new Set([...known].filter(id => !pool().some(c => c.id === id)));
  saveKnown();
  gradedThisSprint = 0;
  rebuild();
  if (window.__PRMsg) window.__PRMsg('info', 'PROGRESS CLEARED', 'Schedule reset for this filter.', 2.4);
});

/* grade buttons */
document.querySelectorAll('.gradebtn').forEach(btn => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    gradeCard(parseInt(btn.dataset.grade, 10));
  });
});

$('studyPrev').addEventListener('click', (e) => { e.stopPropagation(); go(-1); });
$('studyNext').addEventListener('click', (e) => { e.stopPropagation(); go(1); });
$('studyCard').addEventListener('click', flip);
$('studyCard').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
});
$('studyKnown').addEventListener('click', markKnown);
$('studyAgain').addEventListener('click', () => go(1));
$('studyShuffle').addEventListener('click', () => {
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  idx = 0; flipped = false; render();
});
$('studyReset').addEventListener('click', () => {
  order.forEach(c => known.delete(c.id));
  saveKnown();
  if (SRS) { SRS.reset(pool().map(c => c.id)); }
  gradedThisSprint = 0;
  rebuild();
});

/* swipe support on the card */
let tx = 0, ty = 0, touched = false;
$('studyCard').addEventListener('pointerdown', e => { tx = e.clientX; ty = e.clientY; touched = false; });
$('studyCard').addEventListener('pointerup', e => {
  const dx = e.clientX - tx, dy = e.clientY - ty;
  if (Math.abs(dx) > 46 && Math.abs(dx) > Math.abs(dy)) { touched = true; go(dx < 0 ? 1 : -1); }
});

/* keyboard: only while the study screen is open and not typing */
document.addEventListener('keydown', e => {
  const openNow = !$('study').classList.contains('hidden');
  if (!openNow) return;
  const tag = (e.target && e.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const k = e.key;
  // 1–4 grade the card once the answer is showing
  if (mode === 'sprint' && flipped && k >= '1' && k <= '4') {
    e.preventDefault();
    gradeCard(parseInt(k, 10) - 1);
    return;
  }
  if (k === 's') { e.preventDefault(); setMode(mode === 'sprint' ? 'full' : 'sprint'); }
  else if (k === 'ArrowRight') { e.preventDefault(); go(1); }
  else if (k === 'ArrowLeft') { e.preventDefault(); go(-1); }
  else if (k === ' ' || k === 'Enter') { e.preventDefault(); flip(); }
  else if (k.toLowerCase() === 'k') { e.preventDefault(); markKnown(); }
  else if (k === 'Escape') { e.preventDefault(); close(); }
});

window.__PRStudy = { open, close, count: () => ALL.length,
  state: () => ({ focus, unitFilter, idx, total: order.length, mode,
                  sprintLeft: sprintEnd ? Math.max(0, sprintEnd - Date.now()) : 0,
                  graded: gradedThisSprint }),
  setMode, startSprint, endSprint, gradeCard,
  nextLabel: (g) => NEXT_LABEL[g] };
})();
