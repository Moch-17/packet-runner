/* ============================================================
   PACKET RUNNER — optional local background music
   Tracks are chosen with the file picker and kept in this
   browser only (IndexedDB). Nothing is uploaded anywhere.
   ============================================================ */
(() => {
'use strict';

const $ = id => document.getElementById(id);
const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13L19 12z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="5" width="3.4" height="14" rx="1"/><rect x="13.6" y="5" width="3.4" height="14" rx="1"/></svg>';
const ICON_X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const MAX_TRACKS = 20;
const MAX_BYTES = 14 * 1024 * 1024; // per file, keeps IndexedDB comfortable
const DB_NAME = 'packetrunner_media';
const STORE = 'tracks';

let db = null;
let tracks = [];        // [{id, name, size, type, blob}]
let index = 0;
let playing = false;
let audio = null;       // shared <audio> element
let volume = 0.45;      // 0..1
let audioReady = false;

/* ---------------- IndexedDB ---------------- */
function openDB() {
  return new Promise((resolve) => {
    if (!('indexedDB' in window)) return resolve(null);
    let req;
    try { req = indexedDB.open(DB_NAME, 1); } catch (e) { return resolve(null); }
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}
function idbAll() {
  return new Promise((resolve) => {
    if (!db) return resolve([]);
    try {
      const tx = db.transaction(STORE, 'readonly');
      const rq = tx.objectStore(STORE).getAll();
      rq.onsuccess = () => resolve(rq.result || []);
      rq.onerror = () => resolve([]);
    } catch (e) { resolve([]); }
  });
}
function idbPut(rec) {
  return new Promise((resolve) => {
    if (!db) return resolve(false);
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(rec);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (e) { resolve(false); }
  });
}
function idbDelete(id) {
  return new Promise((resolve) => {
    if (!db) return resolve(false);
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (e) { resolve(false); }
  });
}

/* ---------------- helpers ---------------- */
const settings = {
  get() {
    try { return JSON.parse(localStorage.getItem('pr_music') || '{}'); } catch (e) { return {}; }
  },
  set(o) {
    try { localStorage.setItem('pr_music', JSON.stringify(o)); } catch (e) {}
  }
};
function fmtSize(bytes) {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return mb >= 1 ? mb.toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
}
function prettyName(name) {
  return String(name || 'track').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 60);
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------------- audio element ---------------- */
function ensureAudio() {
  if (audio) return audio;
  audio = new Audio();
  audio.preload = 'metadata';
  audio.volume = volume;
  audio.addEventListener('ended', () => next(true));
  audio.addEventListener('error', () => {
    // unreadable file: skip it, but never loop forever
    if (tracks.length > 1) next(true);
    else setPlaying(false);
  });
  audio.addEventListener('play', () => setPlaying(true));
  audio.addEventListener('pause', () => { if (audio.ended) return; setPlaying(false); });
  audioReady = true;
  return audio;
}

function currentTrack() { return tracks[index] || null; }

function loadTrack(i, autoplay) {
  if (!tracks.length) return;
  index = Math.max(0, Math.min(i, tracks.length - 1));
  const t = tracks[index];
  const a = ensureAudio();
  if (t.url) { try { URL.revokeObjectURL(t.url); } catch (e) {} }
  t.url = URL.createObjectURL(t.blob);
  a.src = t.url;
  a.volume = volume;
  render();
  if (autoplay) {
    a.play().then(() => {
      setPlaying(true);
      settings.set(Object.assign(settings.get(), { lastId: t.id, wasPlaying: true }));
    }).catch(() => setPlaying(false));
  } else {
    settings.set(Object.assign(settings.get(), { lastId: t.id }));
  }
}

function play() {
  if (!tracks.length) { flashPanelHint(); return; }
  const a = ensureAudio();
  if (!currentTrack()) { loadTrack(index, true); return; }
  if (!a.src) { loadTrack(index, true); return; }
  a.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
}
function pause() {
  if (audio) audio.pause();
  setPlaying(false);
  settings.set(Object.assign(settings.get(), { wasPlaying: false }));
}
function toggle() { playing ? pause() : play(); }
function next(auto) {
  if (!tracks.length) return;
  loadTrack((index + 1) % tracks.length, playing || auto);
}
function prev() {
  if (!tracks.length) return;
  const a = ensureAudio();
  // restart the track first if we are past 3 seconds, like a normal player
  if (a.currentTime > 3) { a.currentTime = 0; return; }
  loadTrack((index - 1 + tracks.length) % tracks.length, playing);
}

function setPlaying(on) {
  playing = on;
  const btn = $('musicPlay');
  if (btn) btn.textContent = on ? 'PAUSE' : 'PLAY';
  const badge = $('musicBadge');
  if (badge) badge.classList.toggle('hidden', !on);
  const chip = $('hudMusic');
  if (chip) chip.classList.toggle('hidden', !on);
  document.querySelectorAll('.mtracks li').forEach((li, i) => li.classList.toggle('playing', i === index && on));
  render();
}

/* ---------------- rendering ---------------- */
function render() {
  const list = $('musicTracks');
  if (!list) return;
  list.innerHTML = '';
  if (!tracks.length) {
    list.innerHTML = '<li class="mtempty">No tracks yet. Press <b>ADD TRACKS</b> to pick songs from this device.<br>They stay in this browser only.</li>';
    return;
  }
  tracks.forEach((t, i) => {
    const li = document.createElement('li');
    li.className = (i === index ? 'playing' : '');
    li.innerHTML =
      '<span class="mti">' + String(i + 1).padStart(2, '0') + '</span>' +
      '<span class="mtn">' + escapeHtml(t.name) + '</span>' +
      '<span class="mtd">' + fmtSize(t.size) + '</span>' +
      '<button class="mtplay" title="Play this track" aria-label="Play this track">' + (i === index && playing ? ICON_PAUSE : ICON_PLAY) + '</button>' +
      '<button class="mtremove" title="Remove from playlist" aria-label="Remove track">' + ICON_X + '</button>';
    li.querySelector('.mtplay').addEventListener('click', (e) => {
      e.stopPropagation();
      if (i === index) toggle();
      else { index = i; loadTrack(i, true); }
    });
    li.querySelector('.mtremove').addEventListener('click', async (e) => {
      e.stopPropagation();
      const wasCurrent = i === index;
      if (t.url) { try { URL.revokeObjectURL(t.url); } catch (err) {} }
      tracks.splice(i, 1);
      if (db) await idbDelete(t.id);
      if (!tracks.length) { pause(); index = 0; if (audio) audio.removeAttribute('src'); }
      else if (wasCurrent) { index = Math.min(index, tracks.length - 1); loadTrack(index, playing); }
      else if (i < index) index--;
      render();
    });
    list.appendChild(li);
  });
}

function flashPanelHint() {
  const panel = $('musicPanel');
  if (!panel || panel.classList.contains('hidden')) {
    togglePanel(true);
  }
  const list = $('musicTracks');
  if (list) {
    list.style.transition = 'box-shadow .2s';
    list.style.boxShadow = '0 0 0 2px rgba(251,191,36,.5)';
    setTimeout(() => { list.style.boxShadow = ''; }, 500);
  }
}

/* ---------------- file intake ---------------- */
async function addFiles(fileList) {
  const list = [...fileList].filter(f => /^audio\//.test(f.type) || /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|webm)$/i.test(f.name));
  if (!list.length) return;
  const skipped = [];
  for (const f of list) {
    if (tracks.length >= MAX_TRACKS) { skipped.push('playlist is full (max ' + MAX_TRACKS + ')'); break; }
    if (f.size > MAX_BYTES) { skipped.push(f.name + ' is over 14 MB'); continue; }
    const rec = {
      id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      name: prettyName(f.name),
      size: f.size,
      type: f.type,
      blob: f
    };
    if (db) await idbPut(rec);
    tracks.push(rec);
  }
  render();
  const wasEmpty = tracks.length === list.length;
  if (wasEmpty) { index = 0; loadTrack(0, true); }
  if (skipped.length) {
    const note = document.querySelector('.mp-note');
    if (note) { note.textContent = 'Skipped: ' + skipped.join(' · '); }
  }
}
async function restore() {
  db = await openDB();
  if (db) {
    const saved = await idbAll();
    if (saved && saved.length) {
      tracks = saved.sort((a, b) => (a.added || 0) - (b.added || 0));
      const s = settings.get();
      volume = typeof s.volume === 'number' ? s.volume : volume;
      const vi = $('musicVol'); if (vi) vi.value = Math.round(volume * 100);
      const li = tracks.findIndex(t => t.id === s.lastId);
      index = li >= 0 ? li : 0;
      loadTrack(index, false);
      render();
      // resume only after a gesture: arm the first pointer/key event
      if (s.wasPlaying) armResume();
    }
  }
  render();
}

function armResume() {
  const kick = () => {
    document.removeEventListener('pointerdown', kick, true);
    document.removeEventListener('keydown', kick, true);
    if (settings.get().wasPlaying) play();
  };
  document.addEventListener('pointerdown', kick, true);
  document.addEventListener('keydown', kick, true);
}

/* ---------------- panel ---------------- */
function togglePanel(force) {
  const panel = $('musicPanel');
  if (!panel) return;
  const show = force != null ? force : panel.classList.contains('hidden');
  panel.classList.toggle('hidden', !show);
  const btn = $('btnMusic');
  if (btn) btn.classList.toggle('open', show);
  if (show) panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/* ---------------- wiring ---------------- */
function wire() {
  const input = $('musicInput');
  if (input) input.addEventListener('change', async (e) => {
    await addFiles(e.target.files || []);
    e.target.value = '';
  });
  const btnMusic = $('btnMusic');
  if (btnMusic) btnMusic.addEventListener('click', () => togglePanel());
  const chip = $('hudMusic');
  if (chip) chip.addEventListener('click', () => toggle());
  const playBtn = $('musicPlay');
  if (playBtn) playBtn.addEventListener('click', () => toggle());
  const nextBtn = $('musicNext');
  if (nextBtn) nextBtn.addEventListener('click', () => next());
  const prevBtn = $('musicPrev');
  if (prevBtn) prevBtn.addEventListener('click', () => prev());
  const vol = $('musicVol');
  if (vol) vol.addEventListener('input', () => {
    volume = Math.max(0, Math.min(1, (+vol.value || 0) / 100));
    if (audio) audio.volume = volume;
    settings.set(Object.assign(settings.get(), { volume }));
  });
  // global M key mutes music (does not clash with the game keys)
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key.toLowerCase() === 'm') {
      if (!tracks.length) return;
      const a = ensureAudio();
      if (a.volume > 0) { a.dataset.lastVol = a.volume; a.volume = 0; settings.set(Object.assign(settings.get(), { muted: true })); }
      else { a.volume = +(a.dataset.lastVol || volume || 0.4); settings.set(Object.assign(settings.get(), { muted: false })); }
    }
  });
}

wire();
restore().catch(() => render());

/* expose a tiny API so the game HUD can show the music state */
window.__PRMusic = {
  toggle, next, prev, isPlaying: () => playing,
  count: () => tracks.length,
  open: () => togglePanel(true)
};
})();
