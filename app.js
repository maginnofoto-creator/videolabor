// Videolabor – einfacher Videoschnitt mit Looks, Reframing und KI-Ton. Alles läuft lokal im Browser.
{
'use strict';
const APPVER = '29.12.2026, 12:45';
// Passen Seite und Programm nicht zusammen (Zwischenspeicher hat noch die alte Seite), Seite frisch holen statt abzustürzen
if (['b-more-gal', 't-text', 'pgrid', 'dlg-trim', 'projv'].some(id => !document.getElementById(id))) {
  const n = +(sessionStorage.getItem('vl:rl') || 0);
  if (n < 3) { sessionStorage.setItem('vl:rl', n + 1); Promise.resolve(window.caches && caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('videolabor-')).map(k => caches.delete(k))))).then(() => fetch('index.html', { cache: 'reload' })).catch(() => {}).finally(() => location.reload()); }
  throw new Error('Seite und Programm passen nicht zusammen, Update wird geladen');
}
sessionStorage.removeItem('vl:rl');
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const uid = () => Math.random().toString(36).slice(2, 9);
const toastEl = $('#toast'); let toastT = 0;
const toast = (m, ms = 2800) => { toastEl.textContent = m; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), ms); };
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const fmtT = (t, dec = true) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60), s = t - m * 60; return String(m).padStart(2, '0') + ':' + (dec ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0')); };
$('#ver1').textContent = 'Videolabor, Version vom ' + APPVER;

// ---------- IndexedDB ----------
let idb = null;
const idbReady = new Promise(res => { try { const r = indexedDB.open('videolabor', 3); r.onupgradeneeded = () => { const d = r.result; ['thumbs', 'kv', 'blobs', 'wave', 'strips', 'projects'].forEach(n => { if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); }); }; r.onsuccess = () => { idb = r.result; idb.onversionchange = () => { idb.close(); location.reload(); }; res(); }; r.onerror = () => res(); r.onblocked = () => { const t = document.getElementById('toast'); if (t) { t.textContent = 'Das Videolabor ist noch in einem anderen Fenster offen. Bitte dort schließen.'; t.classList.add('show'); } }; } catch (e) { res(); } });
const idbGet = (st, k) => new Promise(res => { if (!idb) return res(null); try { const q = idb.transaction(st).objectStore(st).get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } });
const idbPut = (st, k, v) => { if (!idb) return; try { idb.transaction(st, 'readwrite').objectStore(st).put(v, k); } catch (e) {} };
const idbDel = (st, k) => { if (!idb) return; try { idb.transaction(st, 'readwrite').objectStore(st).delete(k); } catch (e) {} };
const idbAll = st => new Promise(res => { if (!idb) return res([]); try { const out = []; const q = idb.transaction(st).objectStore(st).openCursor(); q.onsuccess = () => { const c = q.result; if (c) { out.push([c.key, c.value]); c.continue(); } else res(out); }; q.onerror = () => res(out); } catch (e) { res([]); } });

// ---------- Medien ----------
const VEXT = 'mp4 mov m4v webm mkv 3gp'.split(' ');
const AEXT = 'mp3 m4a aac wav ogg oga opus flac weba'.split(' ');
const ext = n => { const i = n.lastIndexOf('.'); return i < 0 ? '' : n.slice(i + 1).toLowerCase(); };
const M = new Map();            // key -> Medium
// Eigene, frei verwendbare Hintergrundmusik (im Videolabor komponiert, liegt im Ordner musik/)
const LIBMUSIC = [
  { id: 'lofi', n: 'Lo-Fi Chill', cat: 'Chillig', d: 'Entspannte Beats mit E-Piano und Plattenknistern, 78 BPM', dur: 100.99 },
  { id: 'sunset', n: 'Sonnenuntergang', cat: 'Chillig', d: 'Ruhige Flächen und gezupfte Melodie, ohne harte Drums, 72 BPM', dur: 96.6 },
  { id: 'summer', n: 'Sommer Groove', cat: 'Peppig', d: 'Gute Laune mit Gitarre, Klatschen und Pfeif-Melodie, 112 BPM', dur: 86.96 },
  { id: 'offroad', n: 'Offroad Drive', cat: 'Peppig', d: 'Treibend und rockig, für Action und Fahrszenen, 124 BPM', dur: 94.3 },
  { id: 'electro', n: 'Elektro Energie', cat: 'Elektro', d: 'Pumpender Elektro-Beat mit Aufbau und Drop, 128 BPM', dur: 99.53 },
  { id: 'epic', n: 'Episch', cat: 'Episch', d: 'Filmisch mit Streichern, Klavier und Trommeln, 90 BPM', dur: 88.87 },
];
for (const t of LIBMUSIC) M.set('lib:' + t.id, { key: 'lib:' + t.id, name: t.n, path: 'musik/' + t.id + '.mp3', size: 0, mtime: 0, file: null, url: 'musik/' + t.id + '.mp3', kind: 'audio', lib: true, dur: t.dur, state: 'ok' });
const mkey = f => f.name + '|' + f.size + '|' + f.lastModified;
const goproId = n => { const m = /^G[A-Z](\d{6})\./i.exec(n); return m ? m[1] : null; };
const proxies = new Map();      // GoPro-ID -> LRV-Datei
const LIB = { filter: 'all', sort: ls.get('vl:sort', 'name'), size: ls.get('vl:size', 200), sel: [] };

function addFiles(list) {
  let n = 0; const fresh = [];
  for (const { file, path } of list) {
    const e = ext(file.name); if (file.name.startsWith('.') || file.name.startsWith('._')) continue;
    if (e === 'lrv') { const id = goproId(file.name); if (id) proxies.set(id, file); continue; }
    const kind = VEXT.includes(e) ? 'video' : AEXT.includes(e) ? 'audio' : null; if (!kind) continue;
    const key = mkey(file);
    if (M.has(key)) { const m = M.get(key); if (!m.file) { m.file = file; m.url = null; fresh.push(m); } continue; }
    // Wiedererkennen ohne Zeitstempel (Galerie/Google Fotos liefern bei jeder Auswahl ein neues Datum): gleiche Größe, gleicher Name oder gleiche Art
    { const off = [...M.values()].filter(m => !m.file && !m.ai && m.size === file.size); const hit = off.find(m => m.name === file.name) || (off.length === 1 && off[0].kind === kind ? off[0] : null); if (hit) { hit.file = file; hit.url = null; fresh.push(hit); continue; } }
    const m = { key, name: file.name, path: path || file.name, size: file.size, mtime: file.lastModified, file, kind, dur: 0, w: 0, h: 0, thumb: null, state: 'wait' };
    M.set(key, m); fresh.push(m); n++;
  }
  // GoPro-Proxys zuordnen
  for (const m of M.values()) { if (m.kind === 'video' && !m.proxy) { const id = goproId(m.name); if (id && proxies.has(id)) m.proxy = proxies.get(id); } }
  fresh.forEach(m => probeQ.push(m)); pumpProbe();
  renderLib(); checkMissing();
  return n;
}
const urlOf = m => m.url || (m.file ? (m.url = URL.createObjectURL(m.file)) : null);
const purlOf = m => m.proxyOk ? (m.purl || (m.purl = URL.createObjectURL(m.proxy))) : null;

// Metadaten und Vorschaubild
const probeQ = []; let probing = false;
function waitEv(el, ev, ms) { return new Promise((res, rej) => { const t = setTimeout(() => { cl(); rej(new Error('timeout')); }, ms); const ok = () => { cl(); res(); }; const bad = () => { cl(); rej(new Error('error')); }; const cl = () => { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', bad); }; el.addEventListener(ev, ok); el.addEventListener('error', bad); }); }
async function probeVideo(url, wantThumb) {
  const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.src = url;
  try {
    await waitEv(v, 'loadedmetadata', 20000);
    const r = { dur: v.duration, w: v.videoWidth, h: v.videoHeight };
    if (wantThumb) {
      v.currentTime = Math.min(1, r.dur * 0.25); await waitEv(v, 'seeked', 15000);
      if (v.readyState < 2) await waitEv(v, 'loadeddata', 8000);
      const H = 200, W = Math.round(H * r.w / r.h) || 320; const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(v, 0, 0, W, H);
      r.blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.72));
    }
    return r;
  } finally { v.removeAttribute('src'); v.load(); }
}
async function pumpProbe() {
  if (probing) return; probing = true; await idbReady;
  while (probeQ.length) {
    const m = probeQ.shift(); const tl = $('#lstat'); tl.hidden = false; tl.textContent = 'Clips werden gelesen … noch ' + (probeQ.length + 1);
    try {
      if (m.kind === 'audio') {
        if (!m.dur) { const a = new Audio(); a.preload = 'metadata'; a.src = urlOf(m); await waitEv(a, 'loadedmetadata', 15000); m.dur = a.duration; a.removeAttribute('src'); }
        m.state = 'ok';
      } else {
        const c = await idbGet('thumbs', m.key);
        if (c) { m.dur = c.dur; m.w = c.w; m.h = c.h; m.thumb = URL.createObjectURL(c.blob); }
        else { const r = await probeVideo(urlOf(m), true); m.dur = r.dur; m.w = r.w; m.h = r.h; if (r.blob) { m.thumb = URL.createObjectURL(r.blob); idbPut('thumbs', m.key, { blob: r.blob, dur: r.dur, w: r.w, h: r.h }); } }
        m.state = 'ok';
        if (m.proxy && m.proxyOk == null) { try { const r = await probeVideo(URL.createObjectURL(m.proxy), false); m.proxyOk = Math.abs(r.w / r.h - m.w / m.h) < 0.02 && Math.abs(r.dur - m.dur) < 0.6; } catch (e) { m.proxyOk = false; } }
      }
    } catch (e) { m.state = 'bad'; }
    updTile(m);
    if (P.clips.some(c => c.key === m.key)) { renderTL(); if (!E.playing) requestSeek(E.t); }
  }
  probing = false; $('#lstat').hidden = true; renderLib(); if (!$('#lib').hidden) queueAllStrips();
}

const ASPS = [[16, 9], [9, 16], [4, 3], [3, 4], [8, 7], [1, 1], [21, 9], [3, 2], [2, 3], [4, 5]];
const aspLabel = (w, h) => { if (!w || !h) return ''; const r = w / h; for (const [a, b] of ASPS) if (Math.abs(r - a / b) / (a / b) < 0.02) return a + ':' + b; return r.toFixed(2); };
const resLabel = (w, h) => { const s = Math.max(w, h); return s >= 5000 ? '5.3K' : s >= 3800 ? '4K' : s >= 2600 ? '2.7K' : s >= 1900 ? 'FHD' : s >= 1200 ? 'HD' : s ? 'SD' : ''; };

// ---------- Medien-Ansicht ----------
const grid = $('#grid');
function libList() {
  let a = [...M.values()].filter(m => !m.ai && !m.lib);
  if (LIB.filter === 'video') a = a.filter(m => m.kind === 'video'); else if (LIB.filter === 'audio') a = a.filter(m => m.kind === 'audio'); else if (LIB.filter === 'in') a = a.filter(m => P.clips.some(c => c.key === m.key) || P.audio.some(x => x.key === m.key));
  const s = LIB.sort; a.sort((x, y) => s === 'new' ? y.mtime - x.mtime : s === 'old' ? x.mtime - y.mtime : s === 'long' ? y.dur - x.dur : x.path.localeCompare(y.path, 'de', { numeric: true }));
  return a;
}
function tileInner(m) {
  const inP = P.clips.some(c => c.key === m.key) || P.audio.some(x => x.key === m.key);
  const si = LIB.sel.indexOf(m.key);
  let fr;
  if (m.kind === 'audio') fr = '<div class="fr"><svg class="i" viewBox="0 0 24 24"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';
  else if (m.state === 'bad') fr = '<div class="fr"><span class="bad">Kann auf diesem Gerät nicht abgespielt werden</span>';
  else if (m.thumb) fr = '<div class="fr"><img src="' + m.thumb + '" alt="">';
  else fr = '<div class="fr wait">';
  const b = [];
  if (m.dur) b.push('<span class="bdg">' + fmtT(m.dur, false) + '</span>');
  if (m.w) { b.push('<span class="bdg">' + resLabel(m.w, m.h) + ' ' + aspLabel(m.w, m.h) + '</span>'); }
  if (m.proxyOk) b.push('<span class="bdg" title="LRV-Vorschau vorhanden">LRV</span>');
  if (!m.file) b.push('<span class="bdg">nicht verbunden</span>');
  if (inP) b.push('<span class="bdg in r">im Projekt</span>');
  return fr + '<div class="badges">' + b.join('') + '</div>' + (m.state !== 'bad' ? '<span class="num">' + (si >= 0 ? si + 1 : '') + '</span>' : '') + (m.kind === 'video' && m.state === 'ok' ? '<span class="cut" role="button" aria-label="Ausschnitt wählen" title="Ausschnitt wählen"><svg class="i" viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg></span>' : '') + '</div><span class="nm">' + esc(m.name) + '</span>';
}
function renderLib() {
  const list = libList(), any = [...M.values()].some(m => !m.ai && !m.lib);
  $('#empty').hidden = any; $('#lbar').hidden = !any;
  grid.querySelectorAll('.tile').forEach(t => t.remove());
  const frag = document.createDocumentFragment();
  for (const m of list) { const t = document.createElement('button'); t.className = 'tile' + (LIB.sel.includes(m.key) ? ' sel' : ''); t.dataset.k = m.key; t.innerHTML = tileInner(m); frag.appendChild(t); }
  grid.appendChild(frag);
  const nv = list.filter(m => m.kind === 'video').length, na = list.length - nv;
  $('#lcount').textContent = nv + ' Videos' + (na ? ', ' + na + ' Musik' : '');
  selBar();
}
function updTile(m) { const t = grid.querySelector('.tile[data-k="' + CSS.escape(m.key) + '"]'); if (t) { t.innerHTML = tileInner(m); t.classList.toggle('sel', LIB.sel.includes(m.key)); } }
function selBar() { const n = LIB.sel.length; $('#selbar').hidden = !n; $('#selcount').textContent = n + ' ausgewählt'; }
grid.addEventListener('click', e => {
  const t = e.target.closest('.tile'); if (!t) return;
  if (e.target.closest('.cut')) { const m = M.get(t.dataset.k); if (m) openTrim(m); return; }
  if (SC.moved) { SC.moved = false; return; } const m = M.get(t.dataset.k); if (!m || m.state === 'bad') return;
  const i = LIB.sel.indexOf(m.key); if (i >= 0) LIB.sel.splice(i, 1); else LIB.sel.push(m.key);
  LIB.sel.forEach(k => updTile(M.get(k))); updTile(m); selBar();
});
$('#sel-none').onclick = () => { const old = LIB.sel; LIB.sel = []; old.forEach(k => M.get(k) && updTile(M.get(k))); selBar(); };
$('#sel-add').onclick = () => {
  const ms = LIB.sel.map(k => M.get(k)).filter(Boolean); if (!ms.length) return;
  const vids = ms.filter(m => m.kind === 'video'), auds = ms.filter(m => m.kind === 'audio');
  if (vids.some(m => !m.dur)) { toast('Einen Moment, die Clips werden noch gelesen …'); return; }
  const at = P.clips.length ? (locate(E.t) ? locate(E.t).i + 1 : P.clips.length) : 0;
  P.clips.splice(at, 0, ...vids.map(m => newClip(m)));
  for (const m of auds) P.audio.push({ id: uid(), key: m.key, name: m.name, kind: 'file', start: 0, in: 0, dur: m.dur, vol: 0.8, fin: 0, fout: 1.5 });
  LIB.sel = []; commit(); renderLib(); switchView('cut');
  const L = starts(); if (vids.length) { requestSeek(L[at] + 0.001); }
  toast((vids.length ? vids.length + ' Clips' : '') + (vids.length && auds.length ? ' und ' : '') + (auds.length ? auds.length + ' Musik' : '') + ' hinzugefügt');
};
$('#filt').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; LIB.filter = b.dataset.f; $$('#filt .chip').forEach(c => c.classList.toggle('on', c === b)); renderLib(); };
$('#sort').value = LIB.sort; $('#sort').onchange = e => { LIB.sort = e.target.value; ls.set('vl:sort', LIB.sort); renderLib(); };
$('#zoom').value = LIB.size; grid.style.setProperty('--sz', LIB.size + 'px');
$('#zoom').oninput = e => { LIB.size = +e.target.value; grid.style.setProperty('--sz', LIB.size + 'px'); ls.set('vl:size', LIB.size); };

// ---------- Vorschau durchscrubben (Stift/Maus darüberfahren, Finger waagerecht ziehen) ----------
// Pro Clip wird einmal ein Filmstreifen aus 30 kleinen Bildern gebaut und gespeichert. Das Durchfahren zeigt dann nur noch diese Bilder: sofort, ohne Video zu dekodieren.
const fastUrl = m => purlOf(m) || urlOf(m);
function seekV(v, t) { if (v.readyState < 1 || v.seeking) { v._pend = t; return; } v.currentTime = t; }
const STRIP = new Map(), SN = 30, SW = 160, SH = 100;
const sOrder = (() => { const o = [], seen = new Set(); for (let st = 16; st >= 1; st /= 2) for (let i = 0; i < SN; i += st) if (!seen.has(i)) { seen.add(i); o.push(i); } return o; })();
const stripQ = []; let stripBusy = false;
function stripOf(m) {
  let s = STRIP.get(m.key);
  if (!s) { const cv = document.createElement('canvas'); cv.width = SW * SN; cv.height = SH; s = { cv, have: new Uint8Array(SN), n: 0, queued: false }; STRIP.set(m.key, s); loadStrip(m, s); }
  return s;
}
async function loadStrip(m, s) {
  await idbReady; const b = await idbGet('strips', m.key);
  if (b) { try { const bmp = await createImageBitmap(b); s.cv.getContext('2d').drawImage(bmp, 0, 0); s.have.fill(1); s.n = SN; scrubRedraw(); return; } catch (e) {} }
  if (!s.queued) { s.queued = true; stripQ.push([m, s]); pumpStrip(); }
}
async function pumpStrip() {
  if (stripBusy) return; stripBusy = true;
  while (stripQ.length) {
    let i = stripQ.findIndex(([m]) => m.key === SC.key); if (i < 0) { if ($('#lib').hidden) break; i = 0; }
    const [m, s] = stripQ.splice(i, 1)[0];
    try { await buildStrip(m, s); } catch (e) {}
  }
  stripBusy = false;
}
async function buildStrip(m, s) {
  if (!m.file) { s.queued = false; return; }
  const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = fastUrl(m);
  try {
    await waitEv(v, 'loadedmetadata', 20000);
    const g = s.cv.getContext('2d'), vw = v.videoWidth, vh = v.videoHeight, A = SW / SH; let sw = vw, sh = vh; if (vw / vh > A) sw = vh * A; else sh = vw / A;
    for (const k of sOrder) {
      if (s.have[k]) continue;
      v.currentTime = Math.min(v.duration - 0.05, (k + 0.5) / SN * v.duration); await waitEv(v, 'seeked', 10000);
      if (v.readyState < 2) await waitEv(v, 'loadeddata', 4000).catch(() => {});
      g.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, k * SW, 0, SW, SH); s.have[k] = 1; s.n++;
      if (SC.key === m.key) scrubRedraw();
    }
    s.cv.toBlob(b => { if (b) idbPut('strips', m.key, b); }, 'image/jpeg', 0.72);
  } finally { v.removeAttribute('src'); v.load(); }
}
const SC = { tile: null, key: null, f: 0, moved: false, x0: 0, y0: 0 };
function scrubEnd() { if (!SC.tile) return; SC.tile.querySelectorAll('.scs,.scl,.sct').forEach(x => x.remove()); SC.tile = SC.key = null; }
function scrubAt(tile, e) {
  const m = M.get(tile.dataset.k); if (!m || m.kind !== 'video' || !m.dur || m.state === 'bad' || !m.file) return;
  const fr = tile.querySelector('.fr'), r = fr.getBoundingClientRect(); SC.f = clamp((e.clientX - r.left) / r.width, 0, 1);
  if (SC.key !== m.key) { scrubEnd(); SC.tile = tile; SC.key = m.key; const c = document.createElement('canvas'); c.className = 'scs'; c.width = SW; c.height = SH; c.style.opacity = 0; fr.appendChild(c); fr.insertAdjacentHTML('beforeend', '<i class="scl"></i><b class="sct"></b>'); const s = stripOf(m); if (s.n < SN && !s.queued && !stripBusy) { s.queued = true; stripQ.push([m, s]); } pumpStrip(); }
  scrubRedraw();
}
function scrubRedraw() {
  if (!SC.tile) return; const m = M.get(SC.key), s = STRIP.get(SC.key), fr = SC.tile.querySelector('.fr'), c = fr && fr.querySelector('.scs'); if (!c || !s || !m) return;
  let k = Math.round(SC.f * (SN - 1));
  if (!s.have[k]) { let best = -1, bd = 99; for (let i = 0; i < SN; i++) if (s.have[i] && Math.abs(i - k) < bd) { bd = Math.abs(i - k); best = i; } k = best; }
  if (k >= 0) { c.getContext('2d').drawImage(s.cv, k * SW, 0, SW, SH, 0, 0, SW, SH); c.style.opacity = 1; }
  fr.querySelector('.scl').style.left = (SC.f * 100) + '%';
  fr.querySelector('.sct').textContent = fmtT(SC.f * m.dur, false) + ' / ' + fmtT(m.dur, false) + (s.n < SN ? '  lädt ' + Math.round(s.n / SN * 100) + ' %' : '');
}
grid.addEventListener('pointerdown', e => { SC.moved = false; SC.x0 = e.clientX; SC.y0 = e.clientY; });
grid.addEventListener('pointermove', e => {
  const tile = e.target.closest('.tile'); if (!tile || !e.target.closest('.fr')) { if (e.pointerType !== 'touch') scrubEnd(); return; }
  if (e.pointerType === 'touch') { if (!e.buttons || Math.abs(e.clientX - SC.x0) < 10) return; }
  if (e.buttons && Math.abs(e.clientX - SC.x0) > 10) SC.moved = true;
  scrubAt(tile, e);
});
grid.addEventListener('pointerover', e => { if (e.pointerType === 'touch') return; const tile = e.target.closest('.tile'); if (tile && e.target.closest('.fr')) scrubAt(tile, e); });
grid.addEventListener('pointerout', e => { if (SC.tile && (!e.relatedTarget || !SC.tile.contains(e.relatedTarget)) && e.pointerType !== 'touch') scrubEnd(); });
grid.addEventListener('pointerup', e => { if (e.pointerType !== 'mouse') setTimeout(() => { if (!SC.moved || e.pointerType === 'touch') scrubEnd(); }, 900); });
grid.addEventListener('pointercancel', () => scrubEnd());
grid.addEventListener('scroll', () => { if (SC.tile) scrubEnd(); }, { passive: true });
function queueAllStrips() { for (const m of M.values()) if (m.kind === 'video' && m.file && m.state === 'ok' && m.dur) stripOf(m); pumpStrip(); }

// ---------- Ausschnitt in der Großansicht wählen ----------
const TR = { m: null, a: 0, b: 0, v: null };
function openTrim(m) {
  if (!m.file) { toast('Dieser Clip ist nicht verbunden. Erst Ordner öffnen oder in der Galerie nochmal auswählen.'); return; }
  if (!m.dur) { toast('Einen Moment, der Clip wird noch gelesen …'); return; }
  scrubEnd(); TR.m = m; TR.a = 0; TR.b = m.dur;
  const v = $('#tr-v'); v.pause(); v.muted = false; v.src = fastUrl(m); TR.v = v; v._pend = null;
  v.onloadedmetadata = () => { if (v._pend != null) { const t = v._pend; v._pend = null; v.currentTime = t; } };
  v.onseeked = () => { if (v._pend != null) { const t = v._pend; v._pend = null; v.currentTime = t; } };
  v.ontimeupdate = trUpd; v.onplay = v.onpause = trUpd;
  $('#tr-name').textContent = m.name;
  $('#tr-bar').style.backgroundImage = m.thumb ? 'url(' + m.thumb + ')' : '';
  $('#dlg-trim').hidden = false; trUpd();
  setTimeout(() => seekV(v, Math.min(1, m.dur * 0.1)), 50);
}
function trUpd() {
  const m = TR.m, v = TR.v; if (!m) return; const d = m.dur, t = v.currentTime || 0;
  if (!v.paused && t >= TR.b - 0.03) { v.pause(); v.currentTime = TR.a; }
  $('#tr-ph').style.left = (t / d * 100) + '%';
  $('#tr-sel').style.left = (TR.a / d * 100) + '%'; $('#tr-sel').style.width = ((TR.b - TR.a) / d * 100) + '%';
  $('#tr-t').textContent = fmtT(t) + ' / ' + fmtT(d);
  $('#tr-info').textContent = 'Ausschnitt: ' + fmtT(TR.a) + ' bis ' + fmtT(TR.b) + ' (' + fmtT(TR.b - TR.a) + ')';
  $('#tr-play').textContent = v.paused ? 'Abspielen' : 'Pause';
  if (!v.paused) requestAnimationFrame(trUpd);
}
(() => {
  const bar = $('#tr-bar');
  const at = e => { const r = bar.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1) * TR.m.dur; };
  bar.addEventListener('pointerdown', e => { bar.setPointerCapture(e.pointerId); TR.v.pause(); seekV(TR.v, at(e)); setTimeout(trUpd, 30); });
  bar.addEventListener('pointermove', e => { if (!TR.m) return; if (e.buttons || e.pointerType === 'pen' || e.pointerType === 'mouse') { if (!TR.v.paused && !e.buttons) return; if (!e.buttons && e.pointerType === 'mouse') return; seekV(TR.v, at(e)); $('#tr-ph').style.left = (at(e) / TR.m.dur * 100) + '%'; $('#tr-t').textContent = fmtT(at(e)) + ' / ' + fmtT(TR.m.dur); } });
  bar.addEventListener('pointerleave', () => { if (TR.m) setTimeout(trUpd, 60); });
})();
$('#tr-play').onclick = () => { const v = TR.v; if (v.paused) { if (v.currentTime < TR.a || v.currentTime >= TR.b - 0.05) v.currentTime = TR.a; v.play().catch(() => {}); } else v.pause(); };
$('#tr-in').onclick = () => { const t = TR.v.currentTime; TR.a = Math.min(t, TR.b - 0.2); trUpd(); };
$('#tr-out').onclick = () => { const t = TR.v.currentTime; TR.b = Math.max(t, TR.a + 0.2); trUpd(); };
$('#tr-reset').onclick = () => { TR.a = 0; TR.b = TR.m.dur; trUpd(); };
const trClose = () => { $('#dlg-trim').hidden = true; if (TR.v) { TR.v.pause(); TR.v.removeAttribute('src'); TR.v.load(); } TR.m = null; };
$('#tr-cancel').onclick = trClose;
$('#tr-add').onclick = () => {
  const m = TR.m; const c = newClip(m); c.in = TR.a; c.out = TR.b;
  const L = locate(E.t); const at = P.clips.length ? (L ? L.i + 1 : P.clips.length) : 0;
  P.clips.splice(at, 0, c); commit(); trClose(); renderLib(); switchView('cut'); requestSeek(starts()[at] + 0.001);
  toast('Ausschnitt (' + fmtT(c.out - c.in) + ') eingefügt');
};

// Ordner / Dateien öffnen
const inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
const canPickDir = 'showDirectoryPicker' in window && !inFrame;
async function scanDir(dh, prefix, out) {
  for await (const [name, h] of dh.entries()) {
    if (name.startsWith('.')) continue;
    if (h.kind === 'directory') await scanDir(h, prefix + name + '/', out);
    else { const e = ext(name); if (VEXT.includes(e) || AEXT.includes(e) || e === 'lrv') out.push({ h, path: prefix + name }); }
  }
}
async function openHandle(dh) {
  $('#lstat').hidden = false; $('#lstat').textContent = 'Ordner wird gelesen …';
  const raw = []; await scanDir(dh, dh.name + '/', raw);
  const out = []; for (const r of raw) { try { out.push({ file: await r.h.getFile(), path: r.path }); } catch (e) {} }
  const n = addFiles(out); toast(n ? n + ' Dateien aus „' + dh.name + '“ geladen' : 'Keine neuen Videos in diesem Ordner gefunden');
}
async function pickFolder() {
  if (canPickDir) { try { const dh = await window.showDirectoryPicker({ id: 'videos', mode: 'read' }); idbPut('kv', 'lastDir', dh); await openHandle(dh); return; } catch (e) { if (e.name === 'AbortError') return; } }
  $('#in-dir').click();
}
function onInput(e) { const fl = [...e.target.files]; e.target.value = ''; if (!fl.length) return; $('#lstat').hidden = false; $('#lstat').textContent = 'Dateien werden gelesen …'; const n = addFiles(fl.map(f => ({ file: f, path: f.webkitRelativePath || f.name }))); toast(n ? n + ' Dateien geladen' : 'Keine neuen Videos gefunden (MP4, MOV, Musik: MP3, M4A, WAV)'); }
['#in-dir', '#in-files', '#in-gal'].forEach(s => $(s).addEventListener('change', onInput));
$('#o-folder').onclick = $('#b-more-folder').onclick = pickFolder;
$('#o-files').onclick = $('#b-more-files').onclick = () => $('#in-files').click();
$('#o-gal').onclick = $('#b-more-gal').onclick = () => $('#in-gal').click();
$('#b-clear').onclick = () => { for (const [k, m] of M) if (!m.ai && !m.lib && !P.clips.some(c => c.key === k) && !P.audio.some(a => a.key === k)) M.delete(k); LIB.sel = []; renderLib(); };
(async () => {
  if (!canPickDir) return; await idbReady; const dh = await idbGet('kv', 'lastDir'); if (!dh) return;
  const r = $('#recent'); r.hidden = false; r.innerHTML = '<button class="btn pri" id="o-last">Zuletzt geöffnet: „' + esc(dh.name) + '“ wieder öffnen</button>';
  $('#o-last').onclick = async () => { try { if ((await dh.queryPermission({ mode: 'read' })) !== 'granted' && (await dh.requestPermission({ mode: 'read' })) !== 'granted') return; await openHandle(dh); } catch (e) { toast('Ordner nicht erreichbar. Ist die Karte angesteckt?'); } };
})();
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', async e => {
  e.preventDefault(); const out = [];
  const walk = (en, pre) => new Promise(res => { if (en.isFile) en.file(f => { out.push({ file: f, path: pre + f.name }); res(); }, res); else if (en.isDirectory) { const rd = en.createReader(), all = []; const next = () => rd.readEntries(async b => { if (!b.length) { for (const c of all) await walk(c, pre + en.name + '/'); res(); } else { all.push(...b); next(); } }, res); next(); } else res(); });
  for (const i of e.dataTransfer.items) { const en = i.webkitGetAsEntry && i.webkitGetAsEntry(); if (en) await walk(en, ''); }
  addFiles(out);
});

// ---------- Projekt ----------
const G0 = { exp: 0, con: 0, hi: 0, sh: 0, sat: 0, vib: 0, temp: 0, tint: 0, fade: 0, vig: 0, grain: 0 };
const newClip = m => ({ id: uid(), key: m.key, name: m.name, in: 0, out: m.dur, speed: 1, vol: 1, mute: false, look: 'none', amt: 1, g: { ...G0 }, fit: 'fill', pos: { x: 0.5, y: 0.5, z: 1 }, kf: [], ease: true });
const newProject = () => ({ v: 1, aspect: '9:16', clips: [], audio: [], fadeIO: true, duck: true, origVol: 1 });
let P = ls.get('vl:proj', null) || newProject();
let lastSnap = JSON.stringify(P); const hist = [], fut = [];
// ---------- Projekte ----------
let PID = ls.get('vl:pid', null), saveT = 0;
function projMedia() {
  const keys = new Set([...P.clips.map(c => c.key), ...P.audio.map(a => a.key)]), o = {};
  for (const k of keys) { const m = M.get(k); if (m) o[k] = { name: m.name, path: m.path, size: m.size, mtime: m.mtime, kind: m.kind, dur: m.dur, w: m.w, h: m.h, ai: m.ai || null }; else if (PMEDIA[k]) o[k] = PMEDIA[k]; }
  return o;
}
let PMEDIA = {};
async function saveProjNow() {
  if (!PID) return; await idbReady; const old = await idbGet('projects', PID);
  PMEDIA = projMedia();
  idbPut('projects', PID, { id: PID, name: P.name || 'Projekt', created: (old && old.created) || Date.now(), updated: Date.now(), data: JSON.parse(JSON.stringify(P)), media: PMEDIA });
}
function save() {
  if (!PID && (P.clips.length || P.audio.length)) { PID = uid(); ls.set('vl:pid', PID); if (!P.name) P.name = 'Projekt vom ' + new Date().toLocaleDateString('de-DE'); projName(); }
  ls.set('vl:proj', P); clearTimeout(saveT); saveT = setTimeout(saveProjNow, 300);
}
function projName() { $('#pname').textContent = P.name || ''; }
async function openProject(id) {
  await saveProjNow(); const rec = await idbGet('projects', id); if (!rec) { toast('Projekt nicht gefunden'); return; }
  pause(); PID = id; ls.set('vl:pid', id); P = rec.data; PMEDIA = rec.media || {};
  lastSnap = JSON.stringify(P); hist.length = 0; fut.length = 0; undoBtns(); SEL = null; E.t = 0;
  await registerOffline(PMEDIA); ls.set('vl:proj', P); projName(); afterChange(); switchView(P.clips.length ? 'cut' : 'lib');
}
async function registerOffline(media) {
  for (const [k, mm] of Object.entries(media || {})) {
    if (M.has(k) || mm.ai) continue;
    const m = { key: k, ...mm, file: null, state: 'ok', thumb: null }; M.set(k, m);
    const c = await idbGet('thumbs', k); if (c) { m.thumb = URL.createObjectURL(c.blob); if (!m.dur) { m.dur = c.dur; m.w = c.w; m.h = c.h; } }
  }
}
async function newProj() {
  const name = (prompt('Name des neuen Projekts, z. B. Offroad Haard:', '') || '').trim(); if (!name) return;
  await saveProjNow(); pause();
  PID = uid(); ls.set('vl:pid', PID); P = newProject(); P.name = name; PMEDIA = {};
  lastSnap = JSON.stringify(P); hist.length = 0; fut.length = 0; undoBtns(); SEL = null; E.t = 0;
  ls.set('vl:proj', P); await saveProjNow(); projName(); afterChange(); switchView('lib'); toast('Projekt „' + name + '“ angelegt. Jetzt Clips auswählen.');
}
async function renderProjects() {
  await idbReady; await saveProjNow();
  const list = (await idbAll('projects')).map(([, v]) => v).sort((a, b) => b.updated - a.updated);
  const g = $('#pgrid');
  const dt = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  g.innerHTML = '<button class="pcard new" data-pnew="1"><svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><b>Neues Projekt</b></button>' +
    list.map(p => { const d = p.data || {}; const n = (d.clips || []).length; const dur = (d.clips || []).reduce((a, c) => a + Math.max(0.05, (c.out - c.in) / c.speed), 0);
      return '<div class="pcard' + (p.id === PID ? ' cur' : '') + '" data-pid="' + p.id + '"><div class="pth" data-pth="' + esc((d.clips && d.clips[0] && d.clips[0].key) || '') + '"></div><div class="pin"><b>' + esc(p.name) + '</b><span>' + n + ' Clips, ' + fmtT(dur, false) + ', ' + esc(d.aspect === 'orig' ? 'Original' : d.aspect || '') + '</span><span>Zuletzt: ' + dt(p.updated) + (p.id === PID ? ' (offen)' : '') + '</span></div><div class="pact"><button class="btn sm pri" data-popen="' + p.id + '">Öffnen</button><button class="btn sm" data-pren="' + p.id + '">Umbenennen</button><button class="btn sm" data-pdel="' + p.id + '">Löschen</button></div></div>'; }).join('');
  $('#pempty').hidden = list.length > 0;
  for (const el of g.querySelectorAll('.pth')) { const k = el.dataset.pth; if (!k) continue; const m = M.get(k); let url = m && m.thumb; if (!url) { const c = await idbGet('thumbs', k); if (c) url = URL.createObjectURL(c.blob); } if (url) el.style.backgroundImage = 'url(' + url + ')'; }
}
$('#pgrid').addEventListener('click', async e => {
  const b = e.target.closest('[data-pnew],[data-popen],[data-pren],[data-pdel],.pcard'); if (!b) return; const d = b.dataset;
  if (d.pnew) return newProj();
  if (d.pren) { const rec = await idbGet('projects', d.pren); const n = (prompt('Neuer Name:', rec.name) || '').trim(); if (!n) return; if (d.pren === PID) { P.name = n; save(); await saveProjNow(); projName(); } else { rec.name = n; rec.data.name = n; idbPut('projects', rec.id, rec); } setTimeout(renderProjects, 150); return; }
  if (d.pdel) { const rec = await idbGet('projects', d.pdel); if (!confirm('Projekt „' + rec.name + '“ wirklich löschen? Deine Videos auf der Karte bleiben erhalten.')) return; idbDel('projects', d.pdel); if (d.pdel === PID) { PID = null; ls.set('vl:pid', null); P = newProject(); lastSnap = JSON.stringify(P); hist.length = 0; fut.length = 0; ls.set('vl:proj', P); projName(); afterChange(); } setTimeout(renderProjects, 150); return; }
  const id = d.popen || d.pid; if (id) { if (id === PID) switchView(P.clips.length ? 'cut' : 'lib'); else openProject(id); }
});
$('#pnew2').onclick = () => newProj();

function commit() { const s = JSON.stringify(P); if (s === lastSnap) return; hist.push(lastSnap); if (hist.length > 80) hist.shift(); lastSnap = s; fut.length = 0; save(); undoBtns(); }
function undoBtns() { $('#b-undo').disabled = !hist.length; $('#b-redo').disabled = !fut.length; }
function restore(s) { P = JSON.parse(s); lastSnap = s; save(); afterChange(); undoBtns(); }
$('#b-undo').onclick = () => { if (!hist.length) return; fut.push(lastSnap); restore(hist.pop()); };
$('#b-redo').onclick = () => { if (!fut.length) return; hist.push(lastSnap); restore(fut.pop()); };

const cdur = c => Math.max(0.05, (c.out - c.in) / c.speed);
function starts() { const s = []; let t = 0; for (const c of P.clips) { s.push(t); t += cdur(c); } s.push(t); return s; }
const total = () => P.clips.reduce((a, c) => a + cdur(c), 0);
function locate(t) { if (!P.clips.length) return null; let a = 0; for (let i = 0; i < P.clips.length; i++) { const c = P.clips[i], d = cdur(c); if (t < a + d || i === P.clips.length - 1) { const lt = clamp(c.in + (t - a) * c.speed, c.in, Math.max(c.in, c.out - 0.03)); return { i, c, lt, start: a }; } a += d; } return null; }
const curClip = () => { const L = locate(E.t); return L ? L.c : null; };

// ---------- Format und Ausschnitt ----------
function outAspect() {
  if (P.aspect === 'orig') { const c = P.clips[0], m = c && M.get(c.key); return m && m.w ? m.w / m.h : 16 / 9; }
  const [a, b] = P.aspect.split(':').map(Number); return a / b;
}
function outDims(short) { const A = outAspect(); let w, h; if (A < 1) { w = short; h = Math.round(short / A); } else { h = short; w = Math.round(short * A); } return [w & ~1, h & ~1]; }
function posAt(c, lt) {
  const k = c.kf; if (!k || !k.length) return c.pos;
  if (lt <= k[0].t) return k[0]; if (lt >= k[k.length - 1].t) return k[k.length - 1];
  for (let i = 0; i < k.length - 1; i++) { const a = k[i], b = k[i + 1]; if (lt >= a.t && lt <= b.t) { let u = (lt - a.t) / Math.max(1e-6, b.t - a.t); if (c.ease) u = u * u * (3 - 2 * u); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u }; } }
  return c.pos;
}
function cropOf(m, A, p) { const sa = m.w / m.h; let cw, ch; if (sa > A) { ch = 1; cw = A / sa; } else { cw = 1; ch = sa / A; } cw /= p.z; ch /= p.z; return [(1 - cw) * p.x, (1 - ch) * p.y, cw, ch]; }
function fitRect(m, A) { const sa = m.w / m.h; if (sa > A) { const h = A / sa; return [0, (1 - h) / 2, 1, h]; } const w = sa / A; return [(1 - w) / 2, 0, w, 1]; }

// ---------- Looks ----------
const LOOKS = [
  { id: 'none', n: 'Original' },
  { id: 'action', n: 'Action', g: { con: 30, sat: 15, vib: 35, sh: 15, hi: -20 } },
  { id: 'kino', n: 'Kino', g: { con: 25, sat: -5, hi: -15, sh: 5 }, st: [-0.55, 0.05, 0.45], ht: [0.55, 0.2, -0.35] },
  { id: 'sommer', n: 'Sommer', g: { temp: 35, vib: 25, exp: 5, fade: 10, con: 10 }, ht: [0.3, 0.15, -0.2] },
  { id: 'gold', n: 'Goldene Stunde', g: { temp: 45, tint: 10, con: 10, hi: -20, vib: 15 }, st: [0.15, 0, -0.1], ht: [0.4, 0.2, -0.3] },
  { id: 'kuehl', n: 'Kühl', g: { temp: -35, con: 15, sat: -10 }, st: [-0.2, 0, 0.3] },
  { id: 'wald', n: 'Wald', g: { tint: -15, con: 15, sh: 10, sat: 5 }, st: [-0.2, 0.15, 0.05], ht: [0.2, 0.2, -0.15] },
  { id: 'vintage', n: 'Vintage', g: { fade: 35, sat: -25, con: -10, temp: 20, grain: 25, vig: 25 }, st: [0.1, 0.05, -0.1], ht: [0.2, 0.15, 0] },
  { id: 'matt', n: 'Matt', g: { fade: 45, con: -15, sat: -10 } },
  { id: 'pastell', n: 'Pastell', g: { fade: 30, sat: -20, exp: 10, con: -20, tint: 8 }, ht: [0.15, 0.05, 0.2] },
  { id: 'bleach', n: 'Bleach', g: { con: 45, sat: -55, hi: -15 } },
  { id: 'nacht', n: 'Nacht', g: { temp: -40, exp: -15, con: 20, sat: -20 }, st: [-0.3, -0.05, 0.4] },
  { id: 'sw', n: 'Schwarzweiß', g: { sat: -100, con: 15 } },
  { id: 'noir', n: 'Noir', g: { sat: -100, con: 55, vig: 40, grain: 20, sh: -15 } },
  { id: 'drama', n: 'Drama', g: { con: 40, hi: -35, sh: 25, sat: -15, vig: 30 } },
];
const lookOf = id => LOOKS.find(l => l.id === id) || LOOKS[0];
function gradeOf(c) {
  const L = lookOf(c.look), a = c.amt, r = {};
  for (const k in G0) r[k] = clamp(((L.g && L.g[k]) || 0) * a + (c.g[k] || 0), -100, 100) / 100;
  r.st = (L.st || [0, 0, 0]).map(v => v * a); r.ht = (L.ht || [0, 0, 0]).map(v => v * a);
  return r;
}

// ---------- WebGL-Renderer ----------
const VS = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
const FS = `precision highp float;varying vec2 v;uniform sampler2D T;uniform vec4 uCrop,uFR,uBg;uniform float uFit,uTime;uniform vec2 uOut;uniform vec4 uG1,uG2,uG3;uniform vec3 uST,uHT;
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
vec3 grade(vec3 c){
 c*=exp2(uG1.x*1.5);
 c*=vec3(1.+uG2.z*.16+uG2.w*.05,1.-uG2.w*.1,1.-uG2.z*.16+uG2.w*.05);
 float l=dot(c,vec3(.2126,.7152,.0722));
 float sw=1.-smoothstep(0.,.55,l),hw=smoothstep(.45,1.,l);
 c*=1.+uG1.w*.7*sw;c*=1.+uG1.z*.45*hw;
 c=clamp(c,0.,1.);
 vec3 s=c*c*(3.-2.*c);
 c=uG1.y>=0.?mix(c,s,uG1.y*1.1):mix(c,.5+(c-.5)*.55,-uG1.y);
 l=dot(c,vec3(.2126,.7152,.0722));
 float mx=max(c.r,max(c.g,c.b)),mn=min(c.r,min(c.g,c.b));
 float sat=1.+uG2.x+uG2.y*(1.-clamp((mx-mn)*1.5,0.,1.));
 c=mix(vec3(l),c,max(sat,0.));
 sw=1.-smoothstep(0.,.6,l);hw=smoothstep(.4,1.,l);
 c+=uST*sw*.2+uHT*hw*.16;
 c=mix(c,vec3(.07)+c*.86,uG3.x);
 return c;}
void main(){vec2 uv=v;vec3 c;
 if(uFit>.5&&(uv.x<uFR.x||uv.y<uFR.y||uv.x>uFR.x+uFR.z||uv.y>uFR.y+uFR.w)){
  vec2 b=uBg.xy+uv*uBg.zw;vec3 a=vec3(0.);
  for(int i=0;i<24;i++){float an=float(i)*2.39996;float r=sqrt((float(i)+.5)/24.)*.07;a+=texture2D(T,clamp(b+vec2(cos(an),sin(an))*r*uBg.zw,0.,1.)).rgb;}
  c=a/24.*.5;
 }else{vec2 s=uFit>.5?(uv-uFR.xy)/uFR.zw:uCrop.xy+uv*uCrop.zw;c=texture2D(T,s).rgb;}
 c=grade(c);
 float asp=uOut.x/uOut.y;vec2 d=(uv-.5)*vec2(asp,1.);float vr=length(d)/length(vec2(asp,1.)*.5);
 c*=1.-uG3.y*smoothstep(.35,1.05,vr)*.85;
 c+=(hash(uv*uOut+fract(uTime*7.31)*91.7)-.5)*uG3.z*.16;
 c*=uG3.w;
 gl_FragColor=vec4(clamp(c,0.,1.),1.);}`;
function makeR(cv) {
  const gl = cv.getContext('webgl', { preserveDrawingBuffer: true, antialias: false, alpha: false });
  if (!gl) return null;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(o)); return o; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
  const U = {}; ['uCrop', 'uFR', 'uBg', 'uFit', 'uTime', 'uOut', 'uG1', 'uG2', 'uG3', 'uST', 'uHT'].forEach(n => U[n] = gl.getUniformLocation(pr, n));
  return {
    gl,
    upload(src) { try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); return true; } catch (e) { return false; } },
    draw(o) {
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform4fv(U.uCrop, o.crop); gl.uniform4fv(U.uFR, o.fr); gl.uniform4fv(U.uBg, o.bg); gl.uniform1f(U.uFit, o.fit ? 1 : 0); gl.uniform1f(U.uTime, o.time || 0); gl.uniform2f(U.uOut, cv.width, cv.height);
      const g = o.g; gl.uniform4f(U.uG1, g.exp, g.con, g.hi, g.sh); gl.uniform4f(U.uG2, g.sat, g.vib, g.temp, g.tint); gl.uniform4f(U.uG3, g.fade, g.vig, g.grain, o.bright == null ? 1 : o.bright);
      gl.uniform3fv(U.uST, g.st); gl.uniform3fv(U.uHT, g.ht);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    clear() { gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); },
    overlay(src, fresh) {
      if (!this.p2) { const p2 = gl.createProgram(); gl.attachShader(p2, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p2, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 v;uniform sampler2D T;void main(){gl_FragColor=texture2D(T,v);}')); gl.linkProgram(p2); this.p2 = p2; this.l2 = gl.getAttribLocation(p2, 'p'); this.t2 = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.t2); [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v)); fresh = true; }
      gl.useProgram(this.p2); gl.enableVertexAttribArray(this.l2); gl.vertexAttribPointer(this.l2, 2, gl.FLOAT, false, 0, 0); gl.bindTexture(gl.TEXTURE_2D, this.t2);
      if (fresh) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.viewport(0, 0, cv.width, cv.height); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND);
      gl.useProgram(pr); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0); gl.bindTexture(gl.TEXTURE_2D, tex);
    }
  };
}
const glc = $('#gl'); const R = makeR(glc);
if (!R) toast('WebGL ist nicht verfügbar. Bitte Chrome aktuell halten.', 6000);
function drawParams(c, m, lt, t, W, H) {
  const A = W / H, p = posAt(c, lt);
  const crop = cropOf(m, A, p), fr = fitRect(m, A), bg = cropOf(m, A, { x: 0.5, y: 0.5, z: 1 });
  let bright = 1; if (P.fadeIO && (E.playing || E.exporting)) { const T = total(); bright = clamp(Math.min(t / 0.6, (T - t) / 0.6), 0, 1); }
  return { crop, fr, bg, fit: c.fit === 'fit', g: gradeOf(c), time: t, bright };
}

// ---------- Wiedergabe ----------
const E = { t: 0, playing: false, act: 0, ci: 0, seekBusy: false, pend: false, exporting: false, useProxy: ls.get('vl:proxy', true), duck: 1, previewShort: 720 };
let AC = null, master = null, spk = null;
function audioInit() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  master = AC.createGain(); spk = AC.createGain(); master.connect(spk); spk.connect(AC.destination);
  PL.forEach(p => { try { p.g = AC.createGain(); AC.createMediaElementSource(p.v).connect(p.g); p.g.connect(master); } catch (e) {} });
}
document.addEventListener('pointerdown', audioInit, { once: true });
function mkPlayer() {
  const v = document.createElement('video'); v.playsInline = true; v.preload = 'auto'; $('#players').appendChild(v);
  const p = { v, src: null, prep: -1, g: null, tok: 0 };
  v.addEventListener('loadeddata', () => { if (p === PL[E.act] && !E.playing) render(); });
  v.addEventListener('seeked', () => { if (p === PL[E.act]) { render(); requestAnimationFrame(() => render()); seekDone(); } });
  v.addEventListener('error', () => { if (p === PL[E.act] && p.src) toast('Dieser Clip lässt sich hier nicht abspielen.'); });
  return p;
}
const PL = [mkPlayer(), mkPlayer()];
function setSrc(p, m) { const url = (E.useProxy && !E.exporting && purlOf(m)) || urlOf(m); if (!url) return false; if (p.src !== url) { p.src = url; p.v.src = url; p.prep = -1; } return true; }
function setTime(p, t) { if (p.v.readyState >= 1) p.v.currentTime = t; else p.v.addEventListener('loadedmetadata', () => { p.v.currentTime = t; }, { once: true }); }
function setGains() { PL.forEach((p, i) => { if (!p.g) return; const c = P.clips[E.ci]; p.g.gain.value = i === E.act && c && !c.mute ? c.vol * P.origVol : 0; }); }

function render(mt) {
  if (!R) return;
  const c = P.clips[E.ci], m = c && M.get(c.key), p = PL[E.act];
  if (!c || !m || !m.w || p.v.readyState < 2) { if (!c) R.clear(); return; }
  if (!R.upload(p.v)) return;
  const lt = mt != null ? mt : p.v.currentTime;
  R.draw(drawParams(c, m, lt, E.t, glc.width, glc.height));
  if (P.texts && P.texts.length) { const r = drawTexts(E.t); if (r === true) R.overlay(TC, false); }
  if (E.exporting && EX.track && EX.track.requestFrame) EX.track.requestFrame();
  if (curTab === 'frame') drawMiniSoon();
}
function requestSeek(t) { E.t = clamp(t, 0, Math.max(0, total() - 0.001)); E.pend = true; if (!E.seekBusy) runSeek(); updTime(); }
function runSeek() {
  E.pend = false; const L = locate(E.t); if (!L) { R && R.clear(); return; }
  const prev = E.ci; E.ci = L.i; const m = M.get(L.c.key); const p = PL[E.act];
  if (!m || !setSrc(p, m)) { R && R.clear(); if (prev !== E.ci) onClipChange(); return; }
  E.seekBusy = true; clearTimeout(E.seekTO); E.seekTO = setTimeout(seekDone, 1500);
  setTime(p, L.lt); p.prep = E.ci;
  if (prev !== E.ci) onClipChange();
}
function seekDone() { clearTimeout(E.seekTO); E.seekBusy = false; if (E.pend) runSeek(); else if (!E.playing) prepNext(); }
const contiguous = (a, b) => a && b && a.key === b.key && Math.abs(b.in - a.out) < 0.05 && Math.abs(a.speed - b.speed) < 1e-3;
function prepNext() {
  const c = P.clips[E.ci], n = P.clips[E.ci + 1]; if (!n || contiguous(c, n)) return;
  const q = PL[1 - E.act], m = M.get(n.key); if (!m || !setSrc(q, m)) return;
  if (q.prep !== E.ci + 1) { q.v.pause(); setTime(q, n.in); q.prep = E.ci + 1; }
}
function missingKeys() { return [...new Set(P.clips.filter(c => { const m = M.get(c.key); return !m || !m.file || m.state === 'bad'; }).map(c => c.key))]; }
async function play() {
  if (!P.clips.length) return;
  const miss = missingKeys(); if (miss.length) { toast('Es fehlen noch Dateien. Öffne den Ordner mit den Originalen.'); return; }
  audioInit(); if (AC && AC.state === 'suspended') await AC.resume();
  { const els = P.audio.map(aEl).filter(Boolean).filter(o => o.a.readyState < 3); if (els.length) { if (E.exporting) $('#bz-n').textContent = 'Musik wird geladen …'; await Promise.race([Promise.all(els.map(o => new Promise(r => { o.a.addEventListener('canplaythrough', r, { once: true }); o.a.addEventListener('error', r, { once: true }); o.a.load(); }))), new Promise(r => setTimeout(r, 6000))]); } }
  if (E.t >= total() - 0.05) { requestSeek(0); await new Promise(r => setTimeout(r, 120)); }
  const L = locate(E.t); E.ci = L.i; const p = PL[E.act];
  setSrc(p, M.get(L.c.key)); if (Math.abs(p.v.currentTime - L.lt) > 0.05) setTime(p, L.lt);
  p.v.playbackRate = L.c.speed; p.v.preservesPitch = true; setGains();
  try { await p.v.play(); } catch (e) { toast('Abspielen nicht möglich: ' + e.message); return; }
  E.playing = true; window.VL_BUSY = true; playIcon(); prepNext(); requestAnimationFrame(tick);
}
function pause() { if (typeof VR !== 'undefined' && VR.on && VR.rec) { setTimeout(() => stopVoiceRec(), 0); } E.playing = false; window.VL_BUSY = E.exporting; PL.forEach(p => p.v.pause()); AE.forEach(o => o.a.pause()); playIcon(); if (!E.exporting) { renderPane(); updCur(); prepNext(); } }
function advance() {
  const n = E.ci + 1; if (n >= P.clips.length) { endReached(); return; }
  const c = P.clips[E.ci], nc = P.clips[n], p = PL[E.act];
  if (contiguous(c, nc)) { E.ci = n; onClipChange(); prepNext(); return; }
  const q = PL[1 - E.act]; const m = M.get(nc.key); setSrc(q, m);
  if (q.prep !== n) setTime(q, nc.in);
  q.v.playbackRate = nc.speed; q.v.preservesPitch = true;
  E.act = 1 - E.act; E.ci = n; setGains();
  q.v.play().catch(() => {}); p.v.pause(); p.prep = -1;
  onClipChange(); setTimeout(prepNext, 50);
}
function endReached() { const ex = E.exporting; pause(); E.t = total(); updTime(); if (ex) finishExport(); }
function tick() {
  if (!E.playing) return;
  const c = P.clips[E.ci], p = PL[E.act];
  if (c) {
    const lt = p.v.currentTime;
    E.t = starts()[E.ci] + Math.max(0, lt - c.in) / c.speed;
    if (lt >= c.out - 0.02 || p.v.ended) advance();
  }
  if (p.v.currentTime !== E.lastFrameT || E.ci !== E.lastCi) { E.lastFrameT = p.v.currentTime; E.lastCi = E.ci; render(); }
  syncAudio(); if (master) { let f = 1; if (P.fadeIO) { const T = total(); f = clamp(Math.min(E.t / 0.6, (T - E.t) / 0.6), 0, 1); } master.gain.value = f; }
  setScroll(E.t * TL.pps); updTime(); if (E.exporting) exportProgress();
  if (E.playing) requestAnimationFrame(tick);
}
function onClipChange() { setGains(); if (!E.playing) { renderPane(); } else updPaneHead(); updCur(); }
function playIcon() { $('#b-play').innerHTML = E.playing ? '<svg class="i" viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>' : '<svg class="i" viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>'; $('#b-play').setAttribute('aria-label', E.playing ? 'Pause' : 'Abspielen'); }
$('#b-play').onclick = () => E.playing ? pause() : play();
$('#b-start').onclick = () => { pause(); requestSeek(0); setScroll(0); };

// Audio-Spuren
const AE = new Map();
const isMusic = it => it.kind === 'music' || it.kind === 'file';
function aEl(it) {
  let o = AE.get(it.id); const m = M.get(it.key); if (!m || (!m.file && !m.lib)) return null;
  if (!o) { const a = new Audio(); a.preload = 'auto'; a.src = urlOf(m); o = { a, g: null }; if (AC) { try { o.g = AC.createGain(); AC.createMediaElementSource(a).connect(o.g); o.g.connect(master); } catch (e) {} } AE.set(it.id, o); }
  return o;
}
function syncAudio() {
  const T = total();
  const voiceOn = P.audio.some(i => i.kind === 'voice' && E.t >= i.start && E.t < i.start + i.dur);
  E.duck += ((voiceOn && P.duck ? 0.3 : 1) - E.duck) * 0.12;
  for (const it of P.audio) {
    const o = aEl(it); if (!o) continue; const lt = E.t - it.start; const on = lt >= 0 && lt < it.dur && E.t < T;
    if (on) {
      let want = it.in + lt; const md = M.get(it.key); if (it.loop && md && md.dur) want = want % md.dur; o.a.loop = !!it.loop;
      if (o.a.paused) { o.a.currentTime = want; o.a.play().catch(() => {}); } else if (Math.abs(o.a.currentTime - want) > 0.25) o.a.currentTime = want;
      let g = it.vol; if (it.fin > 0) g *= Math.min(1, lt / it.fin); if (it.fout > 0) g *= Math.min(1, (it.dur - lt) / it.fout); if (isMusic(it)) g *= E.duck;
      if (o.g) o.g.gain.value = g; else o.a.volume = clamp(g, 0, 1);
    } else if (!o.a.paused) o.a.pause();
  }
  for (const [id, o] of AE) if (!P.audio.some(i => i.id === id)) { o.a.pause(); AE.delete(id); }
}

// ---------- Zeitleiste ----------
const tl = $('#tl'), tli = $('#tli');
const DR = { moved: false, active: false };
const TL = { pps: ls.get('vl:pps', 40), prog: false, user: false };
const padL = () => tl.clientWidth / 2;
function setScroll(x) { x = Math.round(x); if (Math.abs(tl.scrollLeft - x) < 1) return; TL.prog = true; tl.scrollLeft = x; }
function tickStep() { for (const s of [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]) if (s * TL.pps >= 70) return s; return 600; }
let SEL = null; // { type:'audio', id }
function renderTL() {
  if (DR.active) return;
  const T = total(), pad = padL(), W = T * TL.pps + pad * 2;
  const aEnd = P.audio.reduce((a, i) => Math.max(a, i.start + i.dur), 0);
  tli.style.width = Math.max(W, aEnd * TL.pps + pad * 2) + 'px';
  const st = tickStep(); let r = '<div id="ruler">'; const maxT = Math.max(T, aEnd);
  for (let t = 0; t <= maxT + 0.001; t += st) r += '<span style="left:' + (pad + t * TL.pps) + 'px">' + fmtT(t, st < 1) + '</span><i style="left:' + (pad + t * TL.pps) + 'px"></i>';
  r += '</div>';
  const lab = n => '<span class="tlab" style="left:' + (pad - 8) + 'px">' + n + '</span>';
  let v = '<div class="trk v">' + lab('Video'), o = '<div class="trk o">' + lab('Originalton'); const S = starts(); const cur = locate(E.t);
  P.clips.forEach((c, i) => {
    const m = M.get(c.key), miss = !m || !m.file; if (m) wantWave(m);
    const b = []; if (c.speed !== 1) b.push(c.speed + '×'); if (c.look !== 'none') b.push(esc(lookOf(c.look).n)); if (c.kf.length) b.push('Schwenk'); if (c.mute) b.push('stumm');
    const isCur = cur && cur.i === i && !SEL;
    const L = pad + S[i] * TL.pps + 1, Wd = Math.max(4, cdur(c) * TL.pps - 2);
    v += '<div class="clip' + (miss ? ' miss' : '') + (isCur ? ' cur' : '') + '" data-i="' + i + '" style="left:' + L + 'px;width:' + Wd + 'px;' + (m && m.thumb ? 'background-image:url(' + m.thumb + ')' : '') + '"><span class="cl">' + (miss ? 'Nicht verbunden: ' : '') + esc(c.name) + '</span><span class="cb">' + b.map(x => '<span>' + x + '</span>').join('') + '</span>' + (isCur ? '<span class="hd l" data-h="l"></span><span class="hd r" data-h="r"></span>' : '') + '</div>';
    o += '<div class="ot' + (c.mute || !c.vol || !P.origVol ? ' mute' : '') + (isCur ? ' cur' : '') + '" data-i="' + i + '" style="left:' + L + 'px;width:' + Wd + 'px"><canvas data-wk="' + esc(c.key) + '" data-t0="' + c.in + '" data-t1="' + c.out + '"></canvas>' + (c.mute ? '<span>stumm</span>' : '') + '</div>';
  });
  v += '</div>'; o += '</div>';
  const row = (k, n) => { let s = '<div class="trk ' + k + '">' + lab(n); for (const it of P.audio) { if ((k === 'a2') !== isMusic(it)) continue; const m = M.get(it.key); if (m) wantWave(m); const on = SEL && SEL.type === 'audio' && SEL.id === it.id; s += '<div class="au ' + it.kind + (on ? ' on' : '') + '" data-a="' + it.id + '" style="left:' + (pad + it.start * TL.pps) + 'px;width:' + Math.max(6, it.dur * TL.pps) + 'px"><canvas data-wk="' + esc(it.key) + '" data-t0="' + it.in + '" data-t1="' + (it.in + it.dur) + '"' + (it.loop ? ' data-loop="1"' : '') + '></canvas><span>' + esc(it.name) + '</span>' + (on ? '<span class="hd l" data-h="l"></span><span class="hd r" data-h="r"></span>' : '') + '</div>'; } return s + '</div>'; };
  const lanes = [], laneOf = {}; for (const it of TX().slice().sort((a, b) => a.start - b.start)) { let l = lanes.findIndex(e => e <= it.start + 0.01); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = it.start + it.dur; laneOf[it.id] = l; } const nl = Math.max(1, lanes.length);
  let tx = '<div class="trk tx">' + lab('Text'); for (const it of TX()) { const on = SEL && SEL.type === 'text' && SEL.id === it.id; tx += '<div class="txb' + (on ? ' on' : '') + '" data-x="' + it.id + '" style="left:' + (pad + it.start * TL.pps) + 'px;width:' + Math.max(6, it.dur * TL.pps) + 'px;top:' + (laneOf[it.id] * 100 / nl) + '%;height:' + (100 / nl) + '%;bottom:auto"><span>' + esc(it.text.replace(/\n/g, ' ') || '(leer)') + '</span>' + (on ? '<span class="hd l" data-h="l"></span><span class="hd r" data-h="r"></span>' : '') + '</div>'; } tx += '</div>';
  tli.innerHTML = r + tx + v + o + row('a1', 'Sprache') + row('a2', 'Musik');
  tli.querySelectorAll('canvas[data-wk]').forEach(drawWave);
  setScroll(E.t * TL.pps);
  $('#nocl').hidden = P.clips.length > 0;
}
function updCur() { if (DR.active) return; const cur = locate(E.t); const want = cur && !SEL ? cur.i : -1; const el = tli.querySelector('.clip.cur'); if (el && +el.dataset.i === want) return; if (!el && want < 0) return; renderTL(); }
function updTime() { $('#tc').innerHTML = fmtT(E.t) + ' <small>/ ' + fmtT(total()) + '</small>'; }
tl.addEventListener('scroll', () => {
  if (TL.prog) { TL.prog = false; return; }
  if (DR.active) return;
  if (E.playing && !TL.user) return;
  if (E.playing) pause();
  requestSeek(tl.scrollLeft / TL.pps); updCurSoon();
}, { passive: true });
let ucT = 0; const updCurSoon = () => { clearTimeout(ucT); ucT = setTimeout(() => { updCur(); if (!E.playing) renderPaneIfClip(); }, 120); };
tl.addEventListener('pointerdown', () => { TL.user = true; if (E.playing) pause(); });
addEventListener('pointerup', () => { TL.user = false; });
tl.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); zoomTL(e.deltaY < 0 ? 1.25 : 0.8); } else if (E.playing) pause(); }, { passive: false });
function zoomTL(f) { TL.pps = clamp(TL.pps * f, 4, 400); ls.set('vl:pps', TL.pps); renderTL(); }
$('#z-in').onclick = () => zoomTL(1.4); $('#z-out').onclick = () => zoomTL(1 / 1.4);
tli.addEventListener('click', e => {
  if (DR.moved) return;
  const a = e.target.closest('.au'); if (a) { SEL = { type: 'audio', id: a.dataset.a }; renderTL(); showTab('audio'); return; }
  const xb = e.target.closest('.txb'); if (xb) { SEL = { type: 'text', id: xb.dataset.x }; renderTL(); showTab('text'); tcSig = ''; return; }
  const c = e.target.closest('.clip, .ot'); if (c) { const i = +c.dataset.i, S = starts(); SEL = null; if (!(E.t >= S[i] && E.t < S[i + 1])) { requestSeek(S[i] + 0.001); setScroll(E.t * TL.pps); } renderTL(); if (curTab === 'audio' || curTab === 'ki' || curTab === 'text') showTab('clip'); else renderPane(); return; }
  if (SEL) { SEL = null; renderTL(); renderPane(); }
});
// Ziehen: Trimm-Griffe und Audio verschieben
tli.addEventListener('contextmenu', e => e.preventDefault());
tl.addEventListener('touchmove', e => { if (DR.active) e.preventDefault(); }, { passive: false });
function clipTrimFns(h, x0) {
  const i = +h.closest('.clip').dataset.i, c = P.clips[i], m = M.get(c.key), o = { in: c.in, out: c.out }, side = h.dataset.h, el = h.closest('.clip');
  const L0 = parseFloat(el.style.left), W0 = parseFloat(el.style.width); const p = PL[E.act];
  return {
    move: ev => {
      const dx = ev.clientX - x0; if (Math.abs(dx) > 3) DR.moved = true; const ds = dx / TL.pps * c.speed;
      if (side === 'l') { c.in = clamp(o.in + ds, 0, c.out - 0.2); const px = (c.in - o.in) / c.speed * TL.pps; el.style.left = (L0 + px) + 'px'; el.style.width = (W0 - px) + 'px'; if (E.ci === i && p.v.readyState >= 1 && !p.v.seeking) p.v.currentTime = c.in; }
      else { c.out = clamp(o.out + ds, c.in + 0.2, m ? m.dur : o.out); el.style.width = Math.max(4, cdur(c) * TL.pps - 2) + 'px'; if (E.ci === i && p.v.readyState >= 1 && !p.v.seeking) p.v.currentTime = Math.max(c.in, c.out - 0.04); }
      updTime();
    },
    end: () => { const S = starts(); E.t = clamp(E.t, S[i], S[i + 1] - 0.001); if (side === 'r') E.t = Math.min(E.t, S[i + 1] - 0.05); commit(); renderTL(); requestSeek(E.t); renderPane(); }
  };
}
function audioDragFns(it, side, x0, el) {
  const m = it.key ? M.get(it.key) : null; const o = { ...it }; if (!('in' in o)) { o.in = 0; it.in = 0; }
  return {
    move: ev => {
      const dx = ev.clientX - x0; if (Math.abs(dx) > 3) DR.moved = true; const d = dx / TL.pps;
      if (!side) it.start = Math.max(0, o.start + d);
      else if (side === 'l') { const dd = clamp(d, it.key ? -Math.min(o.in, o.start) : -o.start, o.dur - 0.2); it.in = o.in + dd; it.start = o.start + dd; it.dur = o.dur - dd; }
      else it.dur = clamp(o.dur + d, 0.2, it.key && !it.loop ? (m ? m.dur : o.in + o.dur) - it.in : 600);
      el.style.left = (padL() + it.start * TL.pps) + 'px'; el.style.width = Math.max(6, it.dur * TL.pps) + 'px';
    },
    end: () => { if (!it.key) { delete it.in; tcSig = ''; render(); } commit(); renderTL(); renderPane(); }
  };
}
function clipMoveFns(i, x0) {
  const el = tli.querySelector('.clip[data-i="' + i + '"]'), ot = tli.querySelector('.ot[data-i="' + i + '"]');
  const S = starts(), sc0 = tl.scrollLeft, r = tl.getBoundingClientRect(), pad = padL();
  [el, ot].forEach(x => x && x.classList.add('drag'));
  const mk = document.createElement('div'); mk.className = 'insm'; mk.hidden = true; tli.appendChild(mk);
  let k = i, lastX = x0, raf = 0;
  const upd = () => {
    const dx = lastX - x0 + (tl.scrollLeft - sc0); [el, ot].forEach(x => { if (x) x.style.transform = 'translateX(' + dx + 'px)'; });
    const tf = (tl.scrollLeft + lastX - r.left - pad) / TL.pps; let bd = 1e9;
    for (let q = 0; q < S.length; q++) { const d = Math.abs(S[q] - tf); if (d < bd) { bd = d; k = q; } }
    mk.style.left = (pad + S[k] * TL.pps) + 'px'; mk.hidden = k === i || k === i + 1;
  };
  const auto = () => { const edge = 60; let v = 0; if (lastX < r.left + edge) v = -(r.left + edge - lastX) / 3; else if (lastX > r.right - edge) v = (lastX - (r.right - edge)) / 3; if (v) { TL.prog = true; tl.scrollLeft += v; upd(); } raf = requestAnimationFrame(auto); };
  raf = requestAnimationFrame(auto);
  return {
    move: ev => { lastX = ev.clientX; upd(); },
    end: () => {
      cancelAnimationFrame(raf); mk.remove();
      if (k !== i && k !== i + 1) { const j = k > i ? k - 1 : k; const [c] = P.clips.splice(i, 1); P.clips.splice(j, 0, c); commit(); E.t = starts()[j] + 0.001; toast('Clip verschoben'); }
      SEL = null; renderTL(); requestSeek(E.t); setScroll(E.t * TL.pps); renderPane();
    }
  };
}
function runDrag(fns) {
  DR.active = true;
  const up = () => { removeEventListener('pointermove', fns.move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); DR.active = false; fns.end(); setTimeout(() => { DR.moved = false; }, 0); };
  addEventListener('pointermove', fns.move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
tli.addEventListener('pointerdown', e => {
  const h = e.target.closest('.hd'), auOn = e.target.closest('.au.on, .txb.on'); const x0 = e.clientX, y0 = e.clientY; DR.moved = false;
  if (h && h.closest('.clip')) { e.preventDefault(); e.stopPropagation(); runDrag(clipTrimFns(h, x0)); return; }
  if (h || auOn) { const el = auOn || h.closest('.au, .txb'); const it = el.dataset.x ? TX().find(a => a.id === el.dataset.x) : P.audio.find(a => a.id === el.dataset.a); if (!it) return; e.preventDefault(); e.stopPropagation(); runDrag(audioDragFns(it, h ? h.dataset.h : null, x0, el)); return; }
  // Gedrückt halten (Touch) bzw. Ziehen (Maus): Clip oder Ton frei verschieben
  const cl = e.target.closest('.clip, .ot'), au = e.target.closest('.au, .txb'); if (!cl && !au) return;
  const mouse = e.pointerType === 'mouse'; let lpT = 0, started = false, fns = null, curX = x0;
  const begin = () => {
    started = true; DR.moved = true; DR.active = true; if (navigator.vibrate) navigator.vibrate(15); if (E.playing) pause();
    if (au) { const isT = !!au.dataset.x; const it = isT ? TX().find(a => a.id === au.dataset.x) : P.audio.find(a => a.id === au.dataset.a); if (!it) { stop(); return; } SEL = { type: isT ? 'text' : 'audio', id: it.id }; au.classList.add('on'); fns = audioDragFns(it, null, curX, au); }
    else fns = clipMoveFns(+cl.dataset.i, curX);
  };
  const mv = ev => { curX = ev.clientX; if (!started) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) { if (mouse) begin(); else stop(); } return; } if (fns) fns.move(ev); };
  const up = () => { const s = started; stop(); if (s && fns) fns.end(); };
  const stop = () => { clearTimeout(lpT); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); DR.active = false; setTimeout(() => { DR.moved = false; }, 0); };
  if (!mouse) lpT = setTimeout(begin, 380);
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
});

// ---------- Wellenformen ----------
const WAVE = new Map(); const WRATE = 50; const waveQ = []; let waveBusy = false;
function wantWave(m) { if (!m || WAVE.has(m.key) || m.state === 'bad') return; if (!m.file && !m.lib) { WAVE.set(m.key, 'offline'); idbReady.then(() => idbGet('wave', m.key)).then(w => { if (w) { WAVE.set(m.key, w); tli.querySelectorAll('canvas[data-wk="' + CSS.escape(m.key) + '"]').forEach(drawWave); } else WAVE.delete(m.key); }); return; } WAVE.set(m.key, 'busy'); waveQ.push(m); pumpWave(); }
async function pumpWave() {
  if (waveBusy) return; waveBusy = true; await idbReady;
  while (waveQ.length) {
    const m = waveQ.shift(); let w = await idbGet('wave', m.key);
    if (!w) { try { w = await computeWave(m); } catch (e) { w = null; } if (w) idbPut('wave', m.key, w); }
    WAVE.set(m.key, w || 'none');
    tli.querySelectorAll('canvas[data-wk="' + CSS.escape(m.key) + '"]').forEach(drawWave);
  }
  waveBusy = false;
}
function drawWave(cv) {
  const w = WAVE.get(cv.dataset.wk); const box = cv.parentElement; const W = Math.min(4096, Math.round(box.clientWidth * (devicePixelRatio || 1))), H = Math.round(box.clientHeight * (devicePixelRatio || 1));
  if (!W || !H) return; cv.width = W; cv.height = H; const g = cv.getContext('2d'); g.clearRect(0, 0, W, H);
  if (!w || typeof w !== 'object') return;
  const pk = w.peaks, t0 = +cv.dataset.t0, t1 = +cv.dataset.t1, mid = H / 2, LN = cv.dataset.loop ? pk.length - 1 : 0;
  g.fillStyle = box.classList.contains('ot') ? 'rgba(150,185,255,.85)' : 'rgba(255,255,255,.45)';
  for (let x = 0; x < W; x++) {
    const a = Math.floor((t0 + (t1 - t0) * x / W) * WRATE), b = Math.max(a + 1, Math.floor((t0 + (t1 - t0) * (x + 1) / W) * WRATE)); let mx = 0;
    for (let q = a; q < b && (LN || q < pk.length); q++) { const v = pk[LN ? q % LN : q]; if (v > mx) mx = v; }
    const hh = Math.sqrt(mx / 255) * (H * 0.46); if (hh > 0.3) g.fillRect(x, mid - hh, 1, hh * 2);
  }
}
function peaksInto(buf, out, startBucket) {
  const sr = buf.sampleRate, per = sr / WRATE, chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
  const n = Math.ceil(buf.length / per);
  for (let b = 0; b < n; b++) { let mx = 0; const s = Math.floor(b * per), e = Math.min(buf.length, Math.floor((b + 1) * per)); for (const d of chs) for (let i = s; i < e; i += 2) { const v = d[i] < 0 ? -d[i] : d[i]; if (v > mx) mx = v; } const k = startBucket + b; if (k < out.length) out[k] = Math.min(255, mx * 255); }
}
const decodeLow = ab => new OfflineAudioContext(1, 1, 8000).decodeAudioData(ab);
async function computeWave(m) {
  if (m.lib) { const buf = await decodeLow(await (await fetch(m.url)).arrayBuffer()); const out = new Uint8Array(Math.ceil(buf.duration * WRATE) + 1); peaksInto(buf, out, 0); return { peaks: out }; }
  const dur = m.dur || 0;
  if (m.kind === 'video' && /\.(mp4|mov|m4v)$/i.test(m.name)) { const r = await waveMp4(m.file, dur); if (r) return r; }
  if (m.file.size > 150e6) return null;
  const buf = await decodeLow(await m.file.arrayBuffer());
  const out = new Uint8Array(Math.ceil(buf.duration * WRATE) + 1); peaksInto(buf, out, 0); return { peaks: out };
}
// AAC-Ton direkt aus der MP4 lesen (nur die Tonspur, ohne die ganze Videodatei zu laden)
async function waveMp4(file, dur) {
  const rd = async (o, l) => new DataView(await file.slice(o, o + l).arrayBuffer());
  const str = (dv, p) => String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3));
  let off = 0, moov = null;
  while (off + 8 <= file.size) { const h = await rd(off, 16); let sz = h.getUint32(0), hl = 8; const t = str(h, 4); if (sz === 1) { sz = Number(h.getBigUint64(8)); hl = 16; } else if (sz === 0) sz = file.size - off; if (sz < 8) return null; if (t === 'moov') { moov = await rd(off + hl, sz - hl); break; } off += sz; }
  if (!moov) return null;
  const kids = (s, e) => { const a = []; let p = s; while (p + 8 <= e) { let sz = moov.getUint32(p), hl = 8; if (sz === 1) { sz = Number(moov.getBigUint64(p + 8)); hl = 16; } else if (sz === 0) sz = e - p; if (sz < hl) break; a.push({ t: str(moov, p + 4), s: p + hl, e: p + sz }); p += sz; } return a; };
  const find = (b, path) => { let cur = b; for (const n of path) { cur = kids(cur.s, cur.e).find(x => x.t === n); if (!cur) return null; } return cur; };
  const root = { s: 0, e: moov.byteLength };
  for (const trak of kids(0, moov.byteLength).filter(b => b.t === 'trak')) {
    const hd = find(trak, ['mdia', 'hdlr']); if (!hd || str(moov, hd.s + 8) !== 'soun') continue;
    const stbl = find(trak, ['mdia', 'minf', 'stbl']); if (!stbl) continue;
    const stsd = find(stbl, ['stsd']); if (!stsd) continue;
    const ent = stsd.s + 8; if (str(moov, ent + 4) !== 'mp4a') continue;
    let ep = -1; for (let p = ent + 8; p < Math.min(stsd.e - 4, ent + 400); p++) if (str(moov, p) === 'esds') { ep = p + 4; break; } if (ep < 0) continue;
    let q = ep + 4; const rdLen = () => { let n = 0; for (let k = 0; k < 4; k++) { const b = moov.getUint8(q++); n = (n << 7) | (b & 0x7f); if (!(b & 0x80)) break; } return n; };
    if (moov.getUint8(q) === 0x03) { q++; rdLen(); q += 2; const fl = moov.getUint8(q++); if (fl & 0x80) q += 2; if (fl & 0x40) q += 1 + moov.getUint8(q); if (fl & 0x20) q += 2; }
    if (moov.getUint8(q) !== 0x04) continue; q++; rdLen(); const oti = moov.getUint8(q); q += 13; if (oti !== 0x40 && oti !== 0x67) continue;
    if (moov.getUint8(q) !== 0x05) continue; q++; rdLen(); const b0 = moov.getUint8(q), b1 = moov.getUint8(q + 1);
    let aot = b0 >> 3; const sfi = ((b0 & 7) << 1) | (b1 >> 7), ch = (b1 >> 3) & 15; if (sfi > 12 || !ch) continue; if (aot < 1 || aot > 4) aot = 2;
    const SR = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350][sfi];
    const stsz = find(stbl, ['stsz']); let fixed = moov.getUint32(stsz.s + 4); const cnt = moov.getUint32(stsz.s + 8); const size = i => fixed || moov.getUint32(stsz.s + 12 + i * 4);
    const co = find(stbl, ['stco']) || find(stbl, ['co64']); const c64 = !find(stbl, ['stco']); const nch = moov.getUint32(co.s + 4); const coff = i => c64 ? Number(moov.getBigUint64(co.s + 8 + i * 8)) : moov.getUint32(co.s + 8 + i * 4);
    const sc = find(stbl, ['stsc']); const nsc = moov.getUint32(sc.s + 4); const runs = []; for (let i = 0; i < nsc; i++) runs.push([moov.getUint32(sc.s + 8 + i * 12), moov.getUint32(sc.s + 12 + i * 12)]);
    const out = new Uint8Array(Math.ceil((cnt * 1024 / SR) * WRATE) + 2);
    let si = 0, ri = 0, parts = [], pLen = 0, pStart = 0, pFrames = 0;
    const flush = async () => { if (!pFrames) return; const all = new Uint8Array(pLen); let o = 0; for (const x of parts) { all.set(x, o); o += x.length; } try { const buf = await decodeLow(all.buffer); peaksInto(buf, out, Math.round(pStart * 1024 / SR * WRATE)); } catch (e) {} parts = []; pLen = 0; pFrames = 0; };
    for (let c = 0; c < nch && si < cnt; c++) {
      while (ri + 1 < runs.length && runs[ri + 1][0] <= c + 1) ri++;
      const spc = runs[ri][1]; let tot = 0; for (let k = 0; k < spc && si + k < cnt; k++) tot += size(si + k);
      const data = new Uint8Array(await file.slice(coff(c), coff(c) + tot).arrayBuffer()); let p = 0;
      for (let k = 0; k < spc && si < cnt; k++, si++) {
        const len = size(si), fl = len + 7; const fr = new Uint8Array(fl);
        fr[0] = 0xFF; fr[1] = 0xF1; fr[2] = ((aot - 1) << 6) | (sfi << 2) | (ch >> 2); fr[3] = ((ch & 3) << 6) | (fl >> 11); fr[4] = (fl >> 3) & 0xFF; fr[5] = ((fl & 7) << 5) | 0x1F; fr[6] = 0xFC;
        fr.set(data.subarray(p, p + len), 7); p += len;
        if (!pFrames) pStart = si; parts.push(fr); pLen += fl; pFrames++;
        if (pFrames >= 1200) await flush();
      }
    }
    await flush();
    return { peaks: out };
  }
  return null;
}
new ResizeObserver(() => { renderTL(); fitCanvas(); }).observe(tl);

// Werkzeuge
function splitAt() {
  if (SEL && SEL.type === 'text') { const it = selText(); if (!it) return; const d = E.t - it.start; if (d < 0.1 || d > it.dur - 0.1) { toast('Der Abspielkopf muss über dem Text stehen.'); return; } TX().push({ ...it, id: uid(), start: E.t, dur: it.dur - d }); it.dur = d; commit(); renderTL(); return; }
  if (SEL && SEL.type === 'audio') {
    const it = P.audio.find(a => a.id === SEL.id); if (!it) return; const d = E.t - it.start;
    if (d < 0.1 || d > it.dur - 0.1) { toast('Der Abspielkopf muss über dem Ton stehen.'); return; }
    const b = { ...it, id: uid(), start: E.t, in: it.in + d, dur: it.dur - d, fin: 0 }; it.dur = d; it.fout = 0; P.audio.push(b); commit(); renderTL(); toast('Ton geteilt'); return;
  }
  const L = locate(E.t); if (!L) return; const c = L.c;
  if (L.lt - c.in < 0.1 || c.out - L.lt < 0.1) { toast('Zu nah am Rand zum Teilen.'); return; }
  const n = JSON.parse(JSON.stringify(c)); n.id = uid(); n.in = L.lt; c.out = L.lt;
  P.clips.splice(L.i + 1, 0, n); commit(); renderTL(); toast('Clip geteilt');
}
function delSel() {
  if (SEL && SEL.type === 'text') { P.texts = TX().filter(a => a.id !== SEL.id); SEL = null; commit(); renderTL(); renderPane(); textRefresh(); return; }
  if (SEL && SEL.type === 'audio') { P.audio = P.audio.filter(a => a.id !== SEL.id); SEL = null; commit(); renderTL(); renderPane(); return; }
  const L = locate(E.t); if (!L) return; P.clips.splice(L.i, 1); commit(); afterChange(); toast('Clip gelöscht. Rückgängig oben links.');
}
function dupSel() {
  if (SEL && SEL.type === 'text') { const it = selText(); if (!it) return; const b = { ...it, id: uid(), start: it.start + it.dur }; TX().push(b); SEL = { type: 'text', id: b.id }; commit(); renderTL(); renderPane(); return; }
  if (SEL && SEL.type === 'audio') { const it = P.audio.find(a => a.id === SEL.id); if (!it) return; const b = { ...it, id: uid(), start: it.start + it.dur }; P.audio.push(b); SEL = { type: 'audio', id: b.id }; commit(); renderTL(); return; }
  const L = locate(E.t); if (!L) return; const n = JSON.parse(JSON.stringify(L.c)); n.id = uid(); P.clips.splice(L.i + 1, 0, n); commit(); renderTL(); updTime();
}
function moveSel(d) {
  const L = locate(E.t); if (!L) return; const j = L.i + d; if (j < 0 || j >= P.clips.length) return;
  const [c] = P.clips.splice(L.i, 1); P.clips.splice(j, 0, c); commit(); const S = starts(); requestSeek(S[j] + Math.min(E.t - L.start, cdur(c) - 0.05)); renderTL();
}
$('#t-split').onclick = splitAt; $('#t-del').onclick = delSel; $('#t-dup').onclick = dupSel;
$('#t-left').onclick = () => moveSel(-1); $('#t-right').onclick = () => moveSel(1);
$('#t-add').onclick = () => switchView('lib');
$('#t-music').onclick = () => { showTab('audio'); setTimeout(() => { const el = $('#libsec'); if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, 50); };
$('#t-ki').onclick = () => showTab('ki');
$('#nocl-go').onclick = () => switchView('lib');
$('#in-music').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  addFiles([{ file: f, path: f.name }]); const m = M.get(mkey(f));
  for (let i = 0; i < 50 && !m.dur && m.state !== 'bad'; i++) await new Promise(r => setTimeout(r, 100));
  if (!m.dur) { toast('Diese Audiodatei kann nicht gelesen werden.'); return; }
  const it = { id: uid(), key: m.key, name: m.name, kind: 'file', start: 0, in: 0, dur: Math.min(m.dur, Math.max(total(), 1)), vol: 0.8, fin: 0.5, fout: 2 };
  P.audio.push(it); SEL = { type: 'audio', id: it.id }; commit(); renderTL(); showTab('audio'); toast('Musik hinzugefügt');
});

// ---------- Vorschau-Canvas ----------
function fitCanvas() {
  if (E.exporting) return;
  const [w, h] = outDims(E.previewShort); if (glc.width !== w || glc.height !== h) { glc.width = w; glc.height = h; }
  const st = $('#stage').getBoundingClientRect(); if (!st.width) return;
  const A = w / h, mw = st.width - 24, mh = st.height - 24; let cw = mw, ch = mw / A; if (ch > mh) { ch = mh; cw = mh * A; }
  glc.style.width = Math.floor(cw) + 'px'; glc.style.height = Math.floor(ch) + 'px';
  render();
}
new ResizeObserver(fitCanvas).observe($('#stage'));
$('#aspect').onchange = e => { P.aspect = e.target.value; commit(); fitCanvas(); renderPane(); };

// Ausschnitt direkt im Bild verschieben und zoomen
const PT = new Map(); let pinch0 = null, drag0 = null;
glc.addEventListener('pointerdown', e => {
  if (curTab !== 'frame') return; const c = curClip(); if (!c) return; if (E.playing) pause();
  glc.setPointerCapture(e.pointerId); PT.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const p = { ...posNow(c) };
  if (PT.size === 1) drag0 = { x: e.clientX, y: e.clientY, p };
  if (PT.size === 2) { const [a, b] = [...PT.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), p }; drag0 = null; }
});
glc.addEventListener('pointermove', e => {
  if (!PT.has(e.pointerId)) return; PT.set(e.pointerId, { x: e.clientX, y: e.clientY }); const c = curClip(); const m = c && M.get(c.key); if (!m) return;
  const A = glc.width / glc.height;
  if (pinch0 && PT.size >= 2) { const [a, b] = [...PT.values()]; const z = clamp(pinch0.p.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch0.d, 1, 4); setPos(c, { ...pinch0.p, z }, true); }
  else if (drag0) {
    const r = glc.getBoundingClientRect(), cr = cropOf(m, A, drag0.p);
    const dxu = (e.clientX - drag0.x) / r.width * cr[2], dyu = (e.clientY - drag0.y) / r.height * cr[3];
    const x = cr[2] < 0.999 ? clamp(drag0.p.x - dxu / (1 - cr[2]), 0, 1) : drag0.p.x, y = cr[3] < 0.999 ? clamp(drag0.p.y - dyu / (1 - cr[3]), 0, 1) : drag0.p.y;
    setPos(c, { ...drag0.p, x, y }, true);
  }
});
const ptEnd = e => { if (!PT.has(e.pointerId)) return; PT.delete(e.pointerId); if (PT.size < 2) pinch0 = null; if (!PT.size) { drag0 = null; commit(); renderPane(); } };
glc.addEventListener('pointerup', ptEnd); glc.addEventListener('pointercancel', ptEnd);
glc.addEventListener('wheel', e => { if (curTab !== 'frame') return; e.preventDefault(); const c = curClip(); if (!c) return; const p = posNow(c); setPos(c, { ...p, z: clamp(p.z * (e.deltaY < 0 ? 1.08 : 0.93), 1, 4) }, true); clearTimeout(glc._w); glc._w = setTimeout(() => { commit(); renderPane(); }, 400); }, { passive: false });
const localT = c => { const L = locate(E.t); return L && L.c === c ? L.lt : c.in; };
const posNow = c => posAt(c, localT(c));
function setPos(c, p, live) {
  p = { x: +p.x, y: +p.y, z: +p.z };
  if (c.kf.length) { const t = localT(c); let k = c.kf.find(k => Math.abs(k.t - t) < 0.15); if (k) Object.assign(k, p); else { c.kf.push({ t, ...p }); c.kf.sort((a, b) => a.t - b.t); } }
  else c.pos = p;
  render(); if (live) syncFrameSliders(c);
}

// ---------- Seitenleiste ----------
let curTab = 'clip';
function showTab(t) { curTab = t; $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); $('#stage').classList.toggle('frame', t === 'frame'); $('#stagehint').hidden = t !== 'frame' || !P.clips.length; renderPane(); }
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.t); };
const sl = (k, label, min, max, step, v, def, fmt) => '<div class="sl' + (def != null && Math.abs(v - def) > 1e-6 ? ' nz' : '') + '"><div class="h"><label data-reset="' + k + '" data-def="' + def + '">' + esc(label) + '</label><output data-o="' + k + '">' + (fmt ? fmt(v) : v) + '</output></div><input type="range" data-k="' + k + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + v + '" aria-label="' + esc(label) + '"></div>';
const tog = (k, label, on) => '<div class="tog"><label for="tg-' + k + '">' + esc(label) + '</label><input type="checkbox" id="tg-' + k + '" data-tg="' + k + '"' + (on ? ' checked' : '') + '></div>';
const FMT = { pct: v => Math.round(v * 100) + ' %', sgn: v => (v > 0 ? '+' : '') + Math.round(v), sec: v => (+v).toFixed(1) + ' s', x: v => v + '×', z: v => Math.round(v * 100) + ' %' };
function paneHead(c) { const L = locate(E.t); return '<div class="ph" id="phd"><b>Clip ' + (L ? L.i + 1 : 0) + ' von ' + P.clips.length + '</b><span>' + esc(c ? c.name : '') + '</span></div>'; }
function updPaneHead() { const h = $('#phd'); const c = curClip(); if (h) h.outerHTML = paneHead(c); }
function renderPaneIfClip() { if (['clip', 'look', 'color', 'frame'].includes(curTab)) renderPane(); }
function renderPane() {
  const pane = $('#pane'), c = curClip();
  if (['clip', 'look', 'color', 'frame'].includes(curTab) && !c) { pane.innerHTML = '<p class="note">Noch kein Clip in der Zeitleiste. Füge unter <b>Medien</b> Clips hinzu.</p>'; return; }
  pane.innerHTML = ({ clip: paneClip, look: paneLook, color: paneColor, frame: paneFrame, audio: paneAudio, ki: paneKI, text: paneText })[curTab](c);
  if (curTab === 'look') drawLooks(c); if (curTab === 'frame') { drawMini(); } if (curTab === 'ki') kiInit();
}
function paneClip(c) {
  const sp = [0.25, 0.5, 1, 1.5, 2, 4];
  return paneHead(c) +
    '<p class="note">Ausschnitt aus der Datei: ' + fmtT(c.in) + ' bis ' + fmtT(c.out) + ', Länge im Video ' + fmtT(cdur(c)) + '. Zum Kürzen den weißen Rahmen in der Zeitleiste an den Griffen ziehen.</p>' +
    '<div class="sec">Tempo</div><div class="chips">' + sp.map(s => '<button class="chip' + (c.speed === s ? ' on' : '') + '" data-speed="' + s + '">' + String(s).replace('.', ',') + '×</button>').join('') + '</div>' +
    '<div class="sec">Ton</div>' + sl('c.vol', 'Lautstärke Originalton', 0, 2, 0.05, c.vol, 1, FMT.pct) + tog('c.mute', 'Originalton aus', c.mute) +
    '<div class="sec">Bearbeiten</div><div class="row"><button class="btn" data-act="split">Teilen</button><button class="btn" data-act="dup">Duplizieren</button><button class="btn" data-act="del">Löschen</button></div>' +
    '<div class="sec">Ganzes Projekt</div>' + tog('P.fadeIO', 'Anfang und Ende weich ein- und ausblenden', P.fadeIO) + sl('P.origVol', 'Originalton aller Clips', 0, 1.5, 0.05, P.origVol, 1, FMT.pct) +
    tog('E.useProxy', 'GoPro-LRV als flüssige Vorschau nutzen', E.useProxy) +
    '<div class="row"><button class="btn" data-act="toproj">Alle Projekte</button></div><p class="ver">Videolabor, Version vom ' + APPVER + '</p>';
}
function paneLook(c) {
  return paneHead(c) + '<div class="looks" id="looks">' + LOOKS.map(l => '<button class="lk' + (c.look === l.id ? ' on' : '') + '" data-look="' + l.id + '"><canvas width="120" height="120"></canvas>' + esc(l.n) + '</button>').join('') + '</div>' +
    (c.look !== 'none' ? '<div class="sec">Stärke</div>' + sl('c.amt', 'Intensität', 0, 1.5, 0.05, c.amt, 1, FMT.pct) : '') +
    '<p class="note">Feinheiten wie Wärme, Kontrast oder Vignette stellst du unter <b>Farbe</b> ein. Sie wirken zusätzlich zum Look.</p>' +
    '<div class="row"><button class="btn" data-act="lookall">Look auf alle Clips übertragen</button></div>';
}
const GL = [['exp', 'Belichtung'], ['con', 'Kontrast'], ['hi', 'Lichter'], ['sh', 'Tiefen'], ['sat', 'Sättigung'], ['vib', 'Dynamik'], ['temp', 'Wärme'], ['tint', 'Tönung'], ['fade', 'Verblassen'], ['vig', 'Vignette'], ['grain', 'Körnung']];
function paneColor(c) {
  return paneHead(c) + '<p class="note">Look: <b>' + esc(lookOf(c.look).n) + '</b>. Doppeltippen auf einen Namen setzt den Regler zurück.</p>' +
    GL.map(([k, n], i) => (i === 0 ? '<div class="sec">Licht</div>' : i === 4 ? '<div class="sec">Farbe</div>' : i === 8 ? '<div class="sec">Effekte</div>' : '') + sl('g.' + k, n, k === 'fade' || k === 'grain' ? 0 : -100, 100, 1, c.g[k], 0, FMT.sgn)).join('') +
    '<div class="row"><button class="btn" data-act="greset">Zurücksetzen</button><button class="btn" data-act="gall">Auf alle Clips übertragen</button></div>';
}
function paneFrame(c) {
  const p = posNow(c), asp = P.aspect;
  const kfs = c.kf.length ? c.kf.map((k, i) => '<span class="kd' + (Math.abs(k.t - localT(c)) < 0.15 ? ' on' : '') + '" data-kf="' + i + '" style="left:' + ((k.t - c.in) / (c.out - c.in) * 100) + '%"></span>').join('') : '';
  return paneHead(c) +
    '<div class="sec">Format fürs ganze Video</div><div class="chips">' + [['9:16', 'Hochkant 9:16'], ['16:9', 'Quer 16:9'], ['1:1', '1:1'], ['4:5', '4:5'], ['orig', 'Original']].map(([v, n]) => '<button class="chip' + (asp === v ? ' on' : '') + '" data-asp="' + v + '">' + n + '</button>').join('') + '</div>' +
    '<div class="sec">Dieser Clip</div><div class="chips"><button class="chip' + (c.fit !== 'fit' ? ' on' : '') + '" data-fit="fill">Ausfüllen (Ausschnitt)</button><button class="chip' + (c.fit === 'fit' ? ' on' : '') + '" data-fit="fit">Ganz zeigen</button></div>' +
    (c.fit === 'fit' ? '<p class="note">Das ganze Bild ist zu sehen, der Rest wird mit einer unscharfen Kopie gefüllt.</p>' :
      '<p class="note" style="margin-top:12px">Im Vorschaubild mit dem Finger verschieben oder hier im Übersichtsbild den Rahmen ziehen.</p><canvas id="mini" width="340" height="200"></canvas>' +
      sl('p.z', 'Zoom', 1, 4, 0.01, +p.z.toFixed(2), 1, FMT.z) + sl('p.x', 'Links / Rechts', 0, 1, 0.005, +p.x.toFixed(3), 0.5, v => Math.round(v * 100)) + sl('p.y', 'Oben / Unten', 0, 1, 0.005, +p.y.toFixed(3), 0.5, v => Math.round(v * 100)) +
      '<div class="sec">Bewegung im Clip</div><p class="note">Der Ausschnitt gleitet während des Clips von einer Position zur nächsten.</p>' +
      '<div class="row"><button class="btn sm" data-pan="lr">Links → Rechts</button><button class="btn sm" data-pan="rl">Rechts → Links</button><button class="btn sm" data-pan="tb">Oben → Unten</button><button class="btn sm" data-pan="zi">Ranzoomen</button><button class="btn sm" data-pan="zo">Rauszoomen</button></div>' +
      (c.kf.length ? '<div class="kfbar" id="kfbar"><span class="ph2" style="left:' + ((localT(c) - c.in) / (c.out - c.in) * 100) + '%"></span>' + kfs + '</div><p class="note">' + c.kf.length + ' Wegpunkte. Abspielkopf auf eine Stelle setzen und das Bild verschieben: Dort entsteht automatisch ein neuer Wegpunkt.</p>' +
        '<div class="row"><button class="btn sm" data-act="kfadd">Wegpunkt hier</button><button class="btn sm" data-act="kfdel">Wegpunkt löschen</button><button class="btn sm" data-act="kfclear">Bewegung entfernen</button></div>' + tog('c.ease', 'Weich anfahren und abbremsen', c.ease)
        : '<div class="row"><button class="btn" data-act="kfstart">Eigene Bewegung mit Wegpunkten</button></div>'));
}
function syncFrameSliders(c) { const p = posNow(c); [['p.z', p.z, FMT.z], ['p.x', p.x], ['p.y', p.y]].forEach(([k, v, f]) => { const i = $('#pane [data-k="' + k + '"]'); if (i) { i.value = v; const o = $('#pane [data-o="' + k + '"]'); if (o) o.textContent = f ? f(v) : Math.round(v * 100); } }); drawMini(); }
function paneAudio() {
  const it = SEL && SEL.type === 'audio' ? P.audio.find(a => a.id === SEL.id) : null;
  const col = k => k === 'voice' ? 'var(--vo)' : k === 'sfx' ? 'var(--fx)' : 'var(--mu)';
  const kn = { voice: 'Sprecher', music: 'Musik', sfx: 'Geräusch', file: 'Musik' };
  let h = '<div class="ph"><b>Audio</b><span>' + P.audio.length + ' Tonspuren</span></div>';
  h += P.audio.length ? P.audio.map(a => '<button class="aitem' + (it && it.id === a.id ? ' on' : '') + '" data-ai="' + a.id + '"><i style="background:' + col(a.kind) + '"></i><span>' + esc(a.name) + '</span><small>' + kn[a.kind] + ', ' + fmtT(a.start, false) + '</small></button>').join('') : '<p class="note">Noch keine Musik oder Sprache. Füge eine Musik-Datei hinzu oder lass dir im Reiter <b>KI</b> Sprecher, Musik oder Geräusche erzeugen.</p>';
  h += '<div class="row"><button class="btn pri" data-act="voicerec">' + (VR.on ? 'Aufnahme stoppen' : 'Eigene Stimme aufnehmen') + '</button></div>' + tog('vr.mute', 'Video beim Aufnehmen stumm (ohne Kopfhörer empfohlen)', VR.mute) + '<p class="note">Die Aufnahme startet am Abspielkopf (' + fmtT(E.t, false) + '), das Video läuft dabei mit. Stopp tippen oder bis zum Ende laufen lassen.</p>';
  const cats = [...new Set(LIBMUSIC.map(t => t.cat))]; const cat = LIBCAT.cur || cats[0];
  h += '<div class="sec" id="libsec">Musik-Bibliothek (frei verwendbar)</div><div class="chips">' + cats.map(c => '<button class="chip' + (c === cat ? ' on' : '') + '" data-lcat="' + c + '">' + c + '</button>').join('') + '</div>' +
    LIBMUSIC.filter(t => t.cat === cat).map(t => '<div class="aitem libt"><button class="ib" data-lprev="' + t.id + '" aria-label="Vorhören">' + (LIBCAT.playing === t.id ? '<svg class="i" viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>' : '<svg class="i" viewBox="0 0 24 24"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>') + '</button><span><b>' + esc(t.n) + '</b><br><small>' + esc(t.d) + '</small></span><button class="btn sm pri" data-ladd="' + t.id + '">Einfügen</button></div>').join('') +
    '<p class="note">Die Stücke wurden für das Videolabor komponiert und gehören dir: frei für YouTube, Instagram und Co., ohne Namensnennung. Sie laufen automatisch in Schleife bis zum Videoende.</p>';
  h += '<div class="row"><button class="btn" data-act="addmusic">+ Eigene Musik-Datei</button><button class="btn" data-act="toki" style="color:#d7b5ff">KI-Ton erzeugen</button></div>';
  if (it) {
    h += '<div class="sec">' + esc(it.name) + '</div>' + (it.key && it.key.startsWith('lib:') || it.loop ? tog('a.loop', 'Wiederholen bis zum Videoende', !!it.loop) : '') + sl('a.vol', 'Lautstärke', 0, 2, 0.05, it.vol, 1, FMT.pct) + sl('a.fin', 'Einblenden', 0, 5, 0.1, it.fin, 0, FMT.sec) + sl('a.fout', 'Ausblenden', 0, 8, 0.1, it.fout, 0, FMT.sec) +
      '<p class="note">In der Zeitleiste den markierten Ton ziehen, um ihn zu verschieben, oder an den Griffen kürzen.</p><div class="row"><button class="btn" data-act="aplayhead">An Abspielkopf setzen</button><button class="btn" data-act="split">Teilen</button><button class="btn" data-act="del">Löschen</button></div>';
  }
  h += '<div class="sec">Mischung</div>' + tog('P.duck', 'Musik leiser, wenn der Sprecher redet', P.duck);
  return h;
}

// Seitenleiste: Eingaben
const pane = $('#pane');
function setKey(k, v, c) {
  const [a, b] = k.split('.');
  if (a === 'c') c[b] = v; else if (a === 'g') c.g[b] = v; else if (a === 'P') P[b] = v;
  else if (a === 'p') { const p = { ...posNow(c) }; p[b] = v; setPos(c, p); }
  else if (a === 'a') { const it = P.audio.find(x => SEL && x.id === SEL.id); if (it) it[b] = v; }
  else if (a === 'E') { E[b] = v; ls.set('vl:proxy', E.useProxy); PL.forEach(p => { p.src = null; }); requestSeek(E.t); }
  else if (a === 'ki') KI[b] = v;
  else if (a === 'vr') { VR[b] = v; ls.set('vl:vrmute', VR.mute); }
  else if (a === 't') { const it = selText(); if (it) { it[b] = v; if (b === 'dur') it.dur = Math.min(v, Math.max(0.2, total() - it.start)); textRefresh(); if (b === 'dur') renderTL(); } }
}
pane.addEventListener('input', e => {
  const k = e.target.dataset.k; if (!k) return; const v = +e.target.value; const c = curClip();
  setKey(k, v, c); const o = pane.querySelector('[data-o="' + k + '"]'); if (o) { const map = { 't.size': v => Math.round(v * 100) + ' %', 't.dur': FMT.sec, 'c.vol': FMT.pct, 'c.amt': FMT.pct, 'P.origVol': FMT.pct, 'a.vol': FMT.pct, 'a.fin': FMT.sec, 'a.fout': FMT.sec, 'p.z': FMT.z, 'ki.mlen': FMT.sec, 'ki.slen': FMT.sec, 'ki.speed': FMT.x }; o.textContent = map[k] ? map[k](v) : k.startsWith('p.') ? Math.round(v * 100) : k.startsWith('g.') ? FMT.sgn(v) : v; }
  e.target.closest('.sl') && e.target.closest('.sl').classList.add('nz');
  if (k.startsWith('g.') || k === 'c.amt' || k.startsWith('p.')) { if (!E.playing) render(); if (k.startsWith('p.')) drawMini(); }
  if (k === 'c.vol' || k === 'P.origVol') setGains();
});
pane.addEventListener('change', e => {
  if (e.target.dataset.k && !e.target.dataset.k.startsWith('ki.')) { commit(); if (e.target.dataset.k === 'c.amt') renderTL(); }
  const t = e.target.dataset.tg; if (t) { setKey(t, e.target.checked, curClip()); if (!t.startsWith('E.')) commit(); setGains(); render(); renderTL(); }
});
pane.addEventListener('dblclick', e => { const l = e.target.closest('[data-reset]'); if (!l) return; const k = l.dataset.reset, d = +l.dataset.def; setKey(k, d, curClip()); commit(); render(); renderPane(); });
pane.addEventListener('click', e => {
  const c = curClip(); const kd = e.target.closest('.kd');
  if (kd && c) { const k = c.kf[+kd.dataset.kf]; const L = locate(E.t); if (k && L) { pause(); requestSeek(L.start + (k.t - c.in) / c.speed); setScroll(E.t * TL.pps); setTimeout(renderPane, 200); } return; }
  const t = e.target.closest('button'); if (!t) return; const d = t.dataset;
  if (d.speed) { c.speed = +d.speed; commit(); renderTL(); renderPane(); requestSeek(E.t); updTime(); return; }
  if (d.look) { c.look = d.look; if (c.look !== 'none' && !c.amt) c.amt = 1; commit(); render(); renderTL(); renderPane(); return; }
  if (d.asp) { P.aspect = d.asp; $('#aspect').value = d.asp; commit(); fitCanvas(); renderPane(); return; }
  if (d.fit) { c.fit = d.fit; commit(); render(); renderPane(); return; }
  if (d.ai) { SEL = { type: 'audio', id: d.ai }; const it = P.audio.find(a => a.id === d.ai); if (it && (E.t < it.start || E.t > it.start + it.dur)) { requestSeek(Math.min(it.start, total() - 0.01)); setScroll(E.t * TL.pps); } renderTL(); renderPane(); return; }
  if (d.pan) {
    const p = posNow(c), m = M.get(c.key); const a = c.in, b = c.out;
    const P0 = { lr: [{ x: 0, y: p.y, z: p.z }, { x: 1, y: p.y, z: p.z }], rl: [{ x: 1, y: p.y, z: p.z }, { x: 0, y: p.y, z: p.z }], tb: [{ x: p.x, y: 0, z: Math.max(p.z, 1) }, { x: p.x, y: 1, z: Math.max(p.z, 1) }], zi: [{ x: p.x, y: p.y, z: 1 }, { x: p.x, y: p.y, z: 1.5 }], zo: [{ x: p.x, y: p.y, z: 1.5 }, { x: p.x, y: p.y, z: 1 }] }[d.pan];
    if (m && (d.pan === 'lr' || d.pan === 'rl') && cropOf(m, outAspect(), p)[2] > 0.995) toast('Kein Platz zum Schwenken: Bei diesem Format ist schon die volle Breite drin. Erst etwas reinzoomen.', 4500);
    if (m && d.pan === 'tb' && cropOf(m, outAspect(), P0[0])[3] > 0.995) toast('Kein Platz nach oben/unten. Erst etwas reinzoomen.', 4000);
    c.kf = [{ t: a, ...P0[0] }, { t: b, ...P0[1] }]; commit(); render(); renderTL(); renderPane(); return;
  }
  switch (d.act) {
    case 'split': splitAt(); renderPane(); break;
    case 'dup': dupSel(); break;
    case 'del': delSel(); break;
    case 'lookall': P.clips.forEach(x => { x.look = c.look; x.amt = c.amt; }); commit(); renderTL(); toast('Look auf ' + P.clips.length + ' Clips übertragen'); break;
    case 'greset': c.g = { ...G0 }; commit(); render(); renderPane(); break;
    case 'gall': P.clips.forEach(x => { x.g = { ...c.g }; x.look = c.look; x.amt = c.amt; }); commit(); renderTL(); toast('Farbe und Look auf alle Clips übertragen'); break;
    case 'kfstart': { const p = posNow(c); c.kf = [{ t: c.in, ...p }, { t: c.out, ...p }]; commit(); renderTL(); renderPane(); toast('Jetzt den Abspielkopf verschieben und das Bild an die gewünschte Stelle ziehen.', 4000); break; }
    case 'kfadd': { const p = posNow(c); setPos(c, p); commit(); renderPane(); break; }
    case 'kfdel': { const tt = localT(c); let bi = -1, bd = 1e9; c.kf.forEach((k, i) => { const dd = Math.abs(k.t - tt); if (dd < bd) { bd = dd; bi = i; } }); if (bi >= 0) { const [k] = c.kf.splice(bi, 1); if (!c.kf.length) c.pos = { x: k.x, y: k.y, z: k.z }; } commit(); render(); renderTL(); renderPane(); break; }
    case 'kfclear': { const p = posNow(c); c.kf = []; c.pos = { x: p.x, y: p.y, z: p.z }; commit(); renderTL(); renderPane(); break; }
    case 'addmusic': $('#in-music').click(); break;
    case 'voicerec': startVoiceRec(); break;
    case 'toki': showTab('ki'); break;
    case 'aplayhead': { const it = P.audio.find(a => SEL && a.id === SEL.id); if (it) { it.start = E.t; commit(); renderTL(); renderPane(); } break; }
    case 'toproj': switchView('proj'); break;
  }
});
// Look-Vorschaubilder
let lkR = null; const lkC = document.createElement('canvas');
function drawLooks(c) {
  const m = M.get(c.key), p = PL[E.act]; if (!m || !m.w || p.v.readyState < 2) return;
  const src = document.createElement('canvas'); const sw = 360, shh = Math.round(360 * m.h / m.w); src.width = sw; src.height = shh;
  try { src.getContext('2d').drawImage(p.v, 0, 0, sw, shh); } catch (e) { return; }
  lkC.width = 120; lkC.height = 120; if (!lkR) lkR = makeR(lkC); if (!lkR) return; lkR.upload(src);
  const lt = localT(c);
  $$('#looks .lk').forEach(b => { const tmp = { ...c, look: b.dataset.look, amt: b.dataset.look === c.look ? c.amt : 1 }; const o = drawParams(tmp, m, lt, E.t, 120, 120); o.bright = 1; lkR.draw(o); b.querySelector('canvas').getContext('2d').drawImage(lkC, 0, 0); });
}
// Übersichtsbild für den Ausschnitt
let miniT = 0; const drawMiniSoon = () => { if (miniT) return; miniT = setTimeout(() => { miniT = 0; drawMini(); }, 120); };
function drawMini() {
  const cv = $('#mini'); const c = curClip(); if (!cv || !c) return; const m = M.get(c.key), p = PL[E.act]; if (!m || !m.w) return;
  const W = cv.clientWidth || 340, H = Math.round(W * m.h / m.w); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
  const g = cv.getContext('2d'); try { if (p.v.readyState >= 2) g.drawImage(p.v, 0, 0, W, H); } catch (e) {}
  const cr = cropOf(m, outAspect(), posNow(c));
  g.fillStyle = 'rgba(0,0,0,.55)'; g.beginPath(); g.rect(0, 0, W, H); g.rect(cr[0] * W, cr[1] * H, cr[2] * W, cr[3] * H); g.fill('evenodd');
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(cr[0] * W + 1, cr[1] * H + 1, cr[2] * W - 2, cr[3] * H - 2);
  if (c.kf.length > 1) { g.strokeStyle = '#f0b35a'; g.lineWidth = 2; g.beginPath(); for (let i = 0; i <= 30; i++) { const q = posAt(c, c.in + (c.out - c.in) * i / 30); const r = cropOf(m, outAspect(), q); const x = (r[0] + r[2] / 2) * W, y = (r[1] + r[3] / 2) * H; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
}
pane.addEventListener('pointerdown', e => {
  const cv = e.target.closest('#mini'); if (!cv) return; const c = curClip(); const m = c && M.get(c.key); if (!m) return; if (E.playing) pause();
  cv.setPointerCapture(e.pointerId); const r = cv.getBoundingClientRect();
  const mv = ev => { const p = posNow(c), cr = cropOf(m, outAspect(), p); const cx = (ev.clientX - r.left) / r.width, cy = (ev.clientY - r.top) / r.height; const x = cr[2] < 0.999 ? clamp((cx - cr[2] / 2) / (1 - cr[2]), 0, 1) : p.x, y = cr[3] < 0.999 ? clamp((cy - cr[3] / 2) / (1 - cr[3]), 0, 1) : p.y; setPos(c, { ...p, x, y }, true); };
  mv(e); const up = () => { cv.removeEventListener('pointermove', mv); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); commit(); renderPane(); };
  cv.addEventListener('pointermove', mv); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
});

// ---------- KI (ElevenLabs) ----------
const KI = { mode: ls.get('vl:kimode', 'voice'), text: '', voice: ls.get('vl:voice', ''), voices: null, mlen: 30, slen: 5, speed: 1, inst: true, busy: false };
const kiKey = () => ls.get('vl:elkey', '');
function paneKI() {
  const key = kiKey(); const T = total();
  if (!KI.mlenSet) KI.mlen = clamp(Math.round(T || 30), 5, 180);
  let h = '<div class="ph"><b>KI-Ton</b><span>mit ElevenLabs</span></div>';
  const keyForm = '<p class="note">Zum Erzeugen braucht die App einmalig deinen ElevenLabs-API-Schlüssel. Du findest ihn auf <a href="https://elevenlabs.io/app/settings/api-keys" target="_blank" rel="noopener" style="color:var(--ac2)">elevenlabs.io unter Einstellungen, API Keys</a>. Er bleibt nur auf diesem Gerät gespeichert.</p><input class="inp" id="ki-key" type="password" placeholder="API-Schlüssel einfügen" autocomplete="off"><div class="row"><button class="btn pri" data-ki="savekey">Speichern</button></div>';
  {
    h += '<div class="chips" style="margin-bottom:12px">' + [['voice', 'Sprecher'], ['music', 'Musik'], ['sfx', 'Geräusch']].map(([v, n]) => '<button class="chip' + (KI.mode === v ? ' on' : '') + '" data-kim="' + v + '">' + n + '</button>').join('') + '</div>';
    const ph = { voice: 'Was soll gesprochen werden? Zum Beispiel: Heute geht es mit dem Bike durch die Haard.', music: 'Was für Musik? Zum Beispiel: chillige Lo-Fi-Beats, entspannt, ohne Gesang, passend zu einer Mountainbike-Tour im Wald', sfx: 'Welches Geräusch? Zum Beispiel: Vögel zwitschern im Wald, leichter Wind' }[KI.mode];
    h += '<div class="ktw"><textarea class="kt" id="ki-text" placeholder="' + esc(ph) + '">' + esc(KI.text) + '</textarea>' + '<button class="micb" data-mic="ki-text" title="Reinsprechen" aria-label="Reinsprechen"><svg class="i" viewBox="0 0 24 24" style="width:24px;height:24px"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>' + '</div><p class="note">Auf das Mikrofon tippen und einfach sagen, was du haben möchtest. Nochmal tippen beendet die Aufnahme.</p>';
    if (KI.mode === 'voice' && key) h += '<label class="fl"><span>Stimme</span><select class="sel" id="ki-voice" style="max-width:none"><option value="">' + (KI.voices ? 'Stimme wählen' : 'Stimmen werden geladen …') + '</option>' + (KI.voices || []).map(v => '<option value="' + v.voice_id + '"' + (v.voice_id === KI.voice ? ' selected' : '') + '>' + esc(v.name) + (v.labels && (v.labels.gender || v.labels.accent) ? ' (' + esc([v.labels.gender, v.labels.accent].filter(Boolean).join(', ')) + ')' : '') + '</option>').join('') + '</select></label>' + sl('ki.speed', 'Sprechtempo', 0.7, 1.2, 0.05, KI.speed, 1, FMT.x) + '<p class="note">Der Sprecher wird an den Abspielkopf (' + fmtT(E.t, false) + ') gelegt.</p>';
    if (KI.mode === 'music') h += sl('ki.mlen', 'Länge', 5, 180, 1, KI.mlen, null, FMT.sec) + tog('ki.inst', 'Ohne Gesang (nur Instrumente)', KI.inst) + '<p class="note">Die Musik startet am Anfang des Videos. Deine Videolänge: ' + fmtT(T, false) + '.</p>';
    if (KI.mode === 'sfx') h += sl('ki.slen', 'Länge', 1, 22, 0.5, KI.slen, null, FMT.sec) + '<p class="note">Das Geräusch wird an den Abspielkopf gelegt.</p>';
    if (!key) return h + keyForm;
    h += '<div class="row"><button class="btn pri" data-ki="gen"' + (KI.busy ? ' disabled' : '') + '>' + (KI.busy ? 'Wird erzeugt …' : 'Erzeugen und einfügen') + '</button></div><div class="kist" id="ki-st"></div>';
    const made = [...M.values()].filter(m => m.ai);
    if (made.length) h += '<div class="sec">Schon erzeugt</div>' + made.slice(-8).reverse().map(m => '<div class="aitem"><span>' + esc(m.name) + '</span><button class="btn sm" data-kire="' + esc(m.key) + '">Einfügen</button><button class="btn sm" data-kidel="' + esc(m.key) + '" aria-label="Löschen">✕</button></div>').join('');
    h += '<div class="sec">Einstellungen</div><div class="row"><button class="btn sm" data-ki="delkey">API-Schlüssel entfernen</button></div><p class="note">Die Texte gehen zu ElevenLabs und verbrauchen dort Guthaben. Deine Videos bleiben auf dem Tablet.</p>';
  }
  return h;
}
async function el(path, body) {
  const r = await fetch('https://api.elevenlabs.io' + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ 'xi-api-key': kiKey() }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) { let msg = r.statusText; try { const j = await r.json(); const d = j.detail || j; msg = (d && (d.message || d.status)) || JSON.stringify(d); } catch (e) {} const er = new Error(msg); er.status = r.status; throw er; }
  return r;
}
async function kiInit() {
  const key = kiKey(); if (!key) return;
  if (KI.mode === 'voice' && !KI.voices && !KI.vload) {
    KI.vload = true;
    try { const r = await el('/v1/voices'); const j = await r.json(); KI.voices = (j.voices || []).sort((a, b) => a.name.localeCompare(b.name)); if (!KI.voice && KI.voices[0]) KI.voice = KI.voices[0].voice_id; }
    catch (e) { KI.voices = []; kiStatus('Stimmen konnten nicht geladen werden: ' + e.message + (e.status === 401 ? ' (Schlüssel prüfen)' : ''), true); KI.vload = false; return; }
    if (curTab === 'ki') renderPane();
  }
}
function kiStatus(t, err) { const s = $('#ki-st'); if (s) { s.textContent = t; s.classList.toggle('err', !!err); } }
let REC = null;
function micToggle(id) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Spracheingabe wird hier nicht unterstützt. Tipp ins Textfeld und nutz das Mikrofon auf der Tastatur.', 4500); const ta = document.getElementById(id); if (ta) ta.focus(); return; }
  if (REC) { REC.stop(); return; }
  const ta = document.getElementById(id); if (!ta) return; const base = ta.value ? ta.value.replace(/\s*$/, ' ') : '';
  REC = new SR(); REC.lang = 'de-DE'; REC.interimResults = true; REC.continuous = true; let fin = '';
  REC.onresult = ev => { let inter = ''; for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) fin += r[0].transcript + ' '; else inter += r[0].transcript; } const t = document.getElementById(id); if (t) { t.value = (base + fin + inter).replace(/\s+$/, inter ? '' : ''); t.dispatchEvent(new Event('input', { bubbles: true })); } };
  REC.onend = () => { REC = null; document.querySelectorAll('.micb.rec').forEach(m => m.classList.remove('rec')); };
  REC.onerror = ev => { if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') toast('Bitte das Mikrofon für das Videolabor erlauben (Schloss-Symbol in der Adressleiste bzw. App-Einstellungen).', 5000); else if (ev.error === 'no-speech') toast('Nichts gehört. Nochmal tippen und sprechen.'); };
  try { REC.start(); const b = document.querySelector('.micb[data-mic="' + id + '"]'); if (b) b.classList.add('rec'); } catch (e) { REC = null; }
}
async function registerBlob(id, blob, name, kind) {
  const m = { key: 'ai:' + id, name, path: name, size: blob.size, mtime: Date.now(), file: blob, kind: 'audio', ai: kind, dur: 0, state: 'wait' };
  M.set(m.key, m);
  const a = new Audio(); a.preload = 'metadata'; a.src = urlOf(m); try { await waitEv(a, 'loadedmetadata', 15000); m.dur = a.duration; m.state = 'ok'; } catch (e) { m.state = 'bad'; }
  if (!isFinite(m.dur)) { try { const ab = await blob.arrayBuffer(); const ctx = AC || new (window.AudioContext || window.webkitAudioContext)(); const buf = await ctx.decodeAudioData(ab); m.dur = buf.duration; m.state = 'ok'; } catch (e) {} }
  return m;
}
function insertAI(m) {
  const kind = m.ai; const T = total();
  const it = { id: uid(), key: m.key, name: m.name, kind, start: kind === 'music' ? 0 : E.t, in: 0, dur: m.dur, vol: kind === 'music' ? 0.6 : 1, fin: kind === 'music' ? 1 : 0, fout: kind === 'music' ? 2.5 : 0 };
  if (kind === 'music' && T > 0) it.dur = Math.min(m.dur, T);
  P.audio.push(it); SEL = { type: 'audio', id: it.id }; commit(); renderTL();
}
async function kiGen() {
  const text = ($('#ki-text') || {}).value || ''; KI.text = text;
  if (!text.trim()) { kiStatus('Bitte erst eintippen oder einsprechen, was du haben möchtest.', true); return; }
  if (KI.mode === 'voice' && !KI.voice) { kiStatus('Bitte eine Stimme wählen.', true); return; }
  if (REC) REC.stop();
  KI.busy = true; renderPane(); kiStatus(KI.mode === 'music' ? 'Musik wird komponiert, das dauert etwa eine halbe bis zwei Minuten …' : 'Wird erzeugt …');
  try {
    let r, name; const short = text.trim().replace(/\s+/g, ' ').slice(0, 34);
    if (KI.mode === 'voice') { r = await el('/v1/text-to-speech/' + encodeURIComponent(KI.voice) + '?output_format=mp3_44100_128', { text, model_id: 'eleven_multilingual_v2', voice_settings: { stability: 0.5, similarity_boost: 0.75, style: 0.15, speed: KI.speed } }); name = 'Sprecher: ' + short; }
    else if (KI.mode === 'music') {
      const body = { prompt: text, music_length_ms: Math.round(KI.mlen * 1000), force_instrumental: !!KI.inst, model_id: 'music_v2_5' };
      try { r = await el('/v1/music?output_format=mp3_44100_128', body); } catch (e) { if (e.status === 400 || e.status === 422) { delete body.model_id; r = await el('/v1/music?output_format=mp3_44100_128', body); } else throw e; }
      name = 'Musik: ' + short;
    } else { r = await el('/v1/sound-generation?output_format=mp3_44100_128', { text, duration_seconds: KI.slen, prompt_influence: 0.4 }); name = 'Geräusch: ' + short; }
    const blob = await r.blob(); const id = uid(); const kind = KI.mode;
    idbPut('blobs', id, { blob, name, kind });
    const m = await registerBlob(id, blob, name, kind); KI.busy = false;
    if (m.state === 'bad' || !m.dur) { renderPane(); kiStatus('Die Audiodatei kam nicht lesbar an.', true); return; }
    insertAI(m); KI.text = ''; renderPane(); kiStatus('Eingefügt: ' + name + ' (' + fmtT(m.dur, false) + ')'); toast('KI-Ton eingefügt');
  } catch (e) {
    KI.busy = false; renderPane();
    const msg = e.status === 401 ? 'Der API-Schlüssel wird nicht akzeptiert oder hat keine Berechtigung dafür.' : e.status === 402 || /quota|credit/i.test(e.message) ? 'Nicht genug ElevenLabs-Guthaben oder das Abo enthält diese Funktion nicht.' : e instanceof TypeError ? 'Keine Verbindung zu ElevenLabs. Bist du online?' : 'Fehler: ' + e.message;
    kiStatus(msg, true);
  }
}
pane.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (b.dataset.mic) { micToggle(b.dataset.mic); return; }
  if (d.kim) { KI.text = ($('#ki-text') || {}).value || KI.text; KI.mode = d.kim; ls.set('vl:kimode', KI.mode); renderPane(); return; }
  if (d.kire) { const m = M.get(d.kire); if (m) { insertAI(m); toast('Eingefügt'); } return; }
  if (d.kidel) { const m = M.get(d.kidel); if (!m) return; if (P.audio.some(a => a.key === m.key)) { toast('Wird noch im Projekt benutzt. Erst dort löschen.'); return; } idbDel('blobs', m.key.slice(3)); M.delete(m.key); renderPane(); return; }
  if (d.ki === 'savekey') { const v = $('#ki-key').value.trim(); if (!v) return; ls.set('vl:elkey', v); KI.voices = null; KI.vload = false; renderPane(); return; }
  if (d.ki === 'delkey') { if (confirm('API-Schlüssel von diesem Gerät entfernen?')) { ls.set('vl:elkey', ''); renderPane(); } return; }
  if (d.ki === 'gen') kiGen();
});
pane.addEventListener('change', e => { if (e.target.id === 'ki-voice') { KI.voice = e.target.value; ls.set('vl:voice', KI.voice); } if (e.target.dataset.tg === 'ki.inst') KI.inst = e.target.checked; if (e.target.dataset.k === 'ki.mlen') KI.mlenSet = true; });
pane.addEventListener('input', e => { if (e.target.id === 'ki-text') KI.text = e.target.value; });

// ---------- Export ----------
const EX = { rec: null, chunks: [], track: null, dest: null, blob: null, t0: 0, lock: null, cancel: false, mime: '', ext: 'mp4' };
function pickMime() { const L = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.4d0033,mp4a.40.2', 'video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']; if (!window.MediaRecorder) return null; return L.find(t => MediaRecorder.isTypeSupported(t)) || null; }
$('#b-export').onclick = () => {
  if (!P.clips.length) { toast('Erst Clips in die Zeitleiste holen.'); return; }
  const miss = missingKeys(); if (miss.length) { toast('Es fehlen noch Dateien. Öffne den Ordner mit den Originalen.'); return; }
  if (!pickMime() || !glc.captureStream) { toast('Dieser Browser kann keine Videos aufnehmen. Bitte Chrome nutzen.', 5000); return; }
  const fmt = $('#aspect').selectedOptions[0].textContent;
  $('#dx-info').textContent = 'Format ' + fmt + ', Länge ' + fmtT(total()) + ', ' + P.clips.length + ' Clips' + (P.audio.length ? ', ' + P.audio.length + ' Tonspuren' : '') + '.';
  $('#dlg-export').hidden = false;
};
$('#dx-cancel').onclick = () => { $('#dlg-export').hidden = true; };
$('#dx-go').onclick = startExport;
async function startExport() {
  $('#dlg-export').hidden = true; pause(); audioInit(); if (!AC) { toast('Audio konnte nicht gestartet werden.'); return; }
  await AC.resume();
  const short = +$('#dx-res').value, q = +$('#dx-q').value; const [w, h] = outDims(short);
  const mime = pickMime(); EX.mime = mime; EX.ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  E.exporting = true; window.VL_BUSY = true; EX.cancel = false; EX.chunks = [];
  glc.width = w; glc.height = h;
  PL.forEach(p => { p.src = null; p.prep = -1; });
  EX.dest = AC.createMediaStreamDestination(); master.connect(EX.dest); spk.gain.value = $('#dx-mute').checked ? 0 : 1;
  const vs = glc.captureStream(0); EX.track = vs.getVideoTracks()[0];
  const ms = new MediaStream([EX.track, ...EX.dest.stream.getAudioTracks()]);
  const bps = Math.round(16e6 * (w * h) / (1080 * 1920) * q);
  try { EX.rec = new MediaRecorder(ms, { mimeType: mime, videoBitsPerSecond: clamp(bps, 3e6, 80e6), audioBitsPerSecond: 192000 }); }
  catch (e) { toast('Export nicht möglich: ' + e.message); stopExportState(); return; }
  EX.rec.ondataavailable = ev => { if (ev.data && ev.data.size) EX.chunks.push(ev.data); };
  $('#bz-t').textContent = 'Wird exportiert …'; $('#bz-b').style.width = '0'; $('#bz-n').textContent = 'Vorbereiten …'; $('#dlg-busy').hidden = false;
  try { EX.lock = await navigator.wakeLock.request('screen'); } catch (e) {}
  requestSeek(0); await new Promise(r => setTimeout(r, 400));
  for (let i = 0; i < 40 && PL[E.act].v.readyState < 3; i++) await new Promise(r => setTimeout(r, 100));
  render();
  EX.rec.start(1000); EX.t0 = performance.now();
  await play(); if (!E.playing) { EX.cancel = true; finishExport(); }
}
function exportProgress() { const T = total(); const f = clamp(E.t / T, 0, 1); $('#bz-b').style.width = (f * 100).toFixed(1) + '%'; const el = (performance.now() - EX.t0) / 1000; $('#bz-n').textContent = fmtT(E.t, false) + ' von ' + fmtT(T, false) + (el > 3 && f > 0.02 ? ', noch etwa ' + Math.max(0, Math.round(el / f - el)) + ' s' : ''); }
function stopExportState() {
  E.exporting = false; window.VL_BUSY = false; if (spk) spk.gain.value = 1; if (EX.dest) { try { master.disconnect(EX.dest); } catch (e) {} EX.dest = null; }
  if (EX.lock) { EX.lock.release().catch(() => {}); EX.lock = null; } if (EX.track) EX.track.stop(); EX.track = null;
  PL.forEach(p => { p.src = null; p.prep = -1; }); fitCanvas(); $('#dlg-busy').hidden = true; requestSeek(0); setScroll(0);
}
function finishExport() {
  const rec = EX.rec; if (!rec) return; EX.rec = null;
  rec.onstop = async () => {
    const cancel = EX.cancel; stopExportState(); if (cancel) { toast('Export abgebrochen'); return; }
    $('#bz-t').textContent = 'Video wird fertiggestellt …'; $('#bz-n').textContent = 'Länge und Bildtabelle werden eingetragen.'; $('#bz-b').style.width = '100%'; $('#dlg-busy').hidden = false; window.VL_BUSY = true;
    const rawB = new Blob(EX.chunks, { type: EX.mime.split(';')[0] }); EX.chunks = [];
    EX.blob = window.VLFix ? await window.VLFix.finalize(rawB, total()) : rawB; $('#dlg-busy').hidden = true; window.VL_BUSY = false;
    const d = new Date(), p2 = n => String(n).padStart(2, '0');
    EX.name = 'Videolabor_' + d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()) + '.' + EX.ext;
    if (EX.url) URL.revokeObjectURL(EX.url); EX.url = URL.createObjectURL(EX.blob); $('#dn-vid').src = EX.url;
    $('#dn-info').textContent = EX.name + ', ' + (EX.blob.size / 1048576).toFixed(1) + ' MB' + (EX.ext === 'webm' ? '. Hinweis: Dieser Browser kann nur WebM aufnehmen, nicht MP4.' : '');
    $('#dn-share').hidden = !(navigator.canShare && navigator.canShare({ files: [new File([EX.blob], EX.name, { type: EX.blob.type })] }));
    $('#dlg-done').hidden = false;
  };
  try { rec.stop(); } catch (e) { rec.onstop(); }
}
$('#bz-stop').onclick = () => { EX.cancel = true; pause(); finishExport(); };
$('#dn-close').onclick = () => { $('#dlg-done').hidden = true; $('#dn-vid').pause(); };
$('#dn-save').onclick = async () => {
  if ('showSaveFilePicker' in window && !inFrame) {
    try { const fh = await window.showSaveFilePicker({ suggestedName: EX.name, types: [{ description: 'Video', accept: { [EX.blob.type]: ['.' + EX.ext] } }] }); const w = await fh.createWritable(); await w.write(EX.blob); await w.close(); toast('Gespeichert'); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = EX.url; a.download = EX.name; document.body.appendChild(a); a.click(); a.remove(); toast('Wird im Ordner „Downloads“ gespeichert');
};
$('#dn-share').onclick = async () => { try { await navigator.share({ files: [new File([EX.blob], EX.name, { type: EX.blob.type })], title: EX.name }); } catch (e) {} };

// ---------- Texte / Überschriften ----------
const TX = () => (P.texts || (P.texts = []));
const TFONTS = { bold: ['Fett', px => '800 ' + px + 'px Inter, sans-serif'], head: ['Plakat', px => px + 'px "Bebas Neue", Impact, sans-serif'], marker: ['Marker', px => px + 'px "Permanent Marker", cursive'], serif: ['Elegant', px => 'italic 700 ' + px + 'px "Playfair Display", Georgia, serif'], clean: ['Schlicht', px => '500 ' + px + 'px Inter, sans-serif'] };
const TSTYLES = { shadow: 'Schatten', outline: 'Umrandung', box: 'Kasten', neon: 'Leuchten' };
const TANIMS = { none: 'Keine', fade: 'Einblenden', pop: 'Aufploppen', slide: 'Hochgleiten', type: 'Schreibmaschine' };
const TCOLS = ['#ffffff', '#ffd400', '#ff8a00', '#ff3b30', '#4d90fe', '#34c759', '#111111'];
const TPRESETS = {
  head: { n: 'Überschrift', font: 'head', size: 0.1, y: 0.18, style: 'shadow', anim: 'pop', color: '#ffffff' },
  sub: { n: 'Untertitel', font: 'bold', size: 0.045, y: 0.84, style: 'box', anim: 'fade', color: '#111111' },
  ort: { n: 'Ort / Info', font: 'marker', size: 0.06, y: 0.72, style: 'outline', anim: 'slide', color: '#ffd400' },
  big: { n: 'Großer Titel', font: 'head', size: 0.16, y: 0.5, style: 'shadow', anim: 'fade', color: '#ffffff' },
  neon: { n: 'Neon', font: 'bold', size: 0.07, y: 0.3, style: 'neon', anim: 'pop', color: '#4d90fe' },
};
const TC = document.createElement('canvas'); let tcSig = '';
const fontsAsked = new Set();
function ensureFont(f) { if (fontsAsked.has(f) || !document.fonts) return; fontsAsked.add(f); document.fonts.load(TFONTS[f][1](40)).then(() => { tcSig = ''; if (!E.playing) render(); }).catch(() => {}); }
const easeOut = u => 1 - Math.pow(1 - u, 3), easeBack = u => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(u - 1, 3) + c1 * Math.pow(u - 1, 2); };
function textState(it, t) {
  const lt = t - it.start; if (lt < 0 || lt >= it.dur) return null;
  const a = clamp(lt / 0.35, 0, 1), o = clamp((it.dur - lt) / 0.3, 0, 1); let alpha = 1, scale = 1, dy = 0, chars = Infinity;
  if (it.anim === 'fade') alpha = Math.min(a, o);
  else if (it.anim === 'pop') { scale = a < 1 ? 0.6 + 0.4 * easeBack(a) : 1; alpha = Math.min(1, a * 3) * o; }
  else if (it.anim === 'slide') { dy = (1 - easeOut(a)) * 0.05; alpha = Math.min(a, o); }
  else if (it.anim === 'type') { const n = it.text.length, d = clamp(n * 0.06, 0.4, 2); chars = Math.floor(n * clamp(lt / d, 0, 1)); alpha = o; }
  return { alpha, scale, dy, chars };
}
function wrapLines(g, text, maxW) {
  const out = []; for (const para of String(text).split('\n')) { const w = para.split(' '); let line = ''; for (const word of w) { const test = line ? line + ' ' + word : word; if (line && g.measureText(test).width > maxW) { out.push(line); line = word; } else line = test; } out.push(line); } return out;
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
const isLight = c => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 150; };
function drawTexts(t) {
  const W = glc.width, H = glc.height; const act = TX().map(it => [it, textState(it, t)]).filter(x => x[1]);
  if (!act.length) return false;
  const sig = W + 'x' + H + JSON.stringify(act.map(([it, s]) => [it.text, it.x, it.y, it.size, it.color, it.style, it.font, Math.round(s.alpha * 50), Math.round(s.scale * 100), Math.round(s.dy * 400), s.chars === Infinity ? -1 : s.chars]));
  if (sig === tcSig) return true;
  tcSig = sig; if (TC.width !== W || TC.height !== H) { TC.width = W; TC.height = H; }
  const g = TC.getContext('2d'); g.clearRect(0, 0, W, H);
  for (const [it, s] of act) {
    ensureFont(it.font); const px = Math.max(8, it.size * H); g.font = TFONTS[it.font] ? TFONTS[it.font][1](px) : TFONTS.bold[1](px);
    let lines = wrapLines(g, it.text, W * 0.88); if (s.chars !== Infinity) { let n = s.chars; lines = lines.map(l => { const r = l.slice(0, Math.max(0, n)); n -= l.length + 1; return r; }); }
    const lh = px * 1.15, bw = Math.max(...lines.map(l => g.measureText(l).width), 1), bh = lh * lines.length;
    const cx = it.x * W, cy = (it.y + s.dy) * H;
    g.save(); g.globalAlpha = s.alpha; g.translate(cx, cy); g.scale(s.scale, s.scale); g.textAlign = 'center'; g.textBaseline = 'middle';
    const y0 = -bh / 2 + lh / 2;
    if (it.style === 'box') { const pad = px * 0.35; g.fillStyle = it.color; rrect(g, -bw / 2 - pad, -bh / 2 - pad * 0.6, bw + pad * 2, bh + pad * 1.2, px * 0.25); g.fill(); }
    lines.forEach((l, i) => {
      const y = y0 + i * lh;
      if (it.style === 'box') { g.fillStyle = isLight(it.color) ? '#111' : '#fff'; g.fillText(l, 0, y); return; }
      if (it.style === 'outline') { g.lineJoin = 'round'; g.lineWidth = px * 0.14; g.strokeStyle = isLight(it.color) ? '#000' : '#fff'; g.strokeText(l, 0, y); g.fillStyle = it.color; g.fillText(l, 0, y); return; }
      if (it.style === 'neon') { g.shadowColor = it.color; g.shadowBlur = px * 0.6; g.fillStyle = it.color; g.fillText(l, 0, y); g.shadowBlur = px * 0.25; g.fillStyle = '#ffffff'; g.fillText(l, 0, y); g.shadowBlur = 0; return; }
      g.shadowColor = 'rgba(0,0,0,.65)'; g.shadowBlur = px * 0.15; g.shadowOffsetY = px * 0.04; g.fillStyle = it.color; g.fillText(l, 0, y); g.shadowBlur = 0; g.shadowOffsetY = 0;
    });
    g.restore();
  }
  R.overlay(TC, true); return 'drawn';
}
function addText(preset) {
  const T = total(); if (!T) { toast('Erst Clips in die Zeitleiste holen.'); return; }
  const p = TPRESETS[preset || 'head']; const start = clamp(E.t, 0, Math.max(0, T - 0.5));
  const it = { id: uid(), text: p.n === 'Untertitel' ? 'Untertitel' : 'Dein Text', start, dur: Math.min(3, T - start), x: 0.5, y: p.y, size: p.size, color: p.color, style: p.style, font: p.font, anim: p.anim };
  TX().push(it); SEL = { type: 'text', id: it.id }; commit(); renderTL(); showTab('text'); render();
  setTimeout(() => { const ta = $('#tx-text'); if (ta) { ta.focus(); ta.select(); } }, 60);
}
const selText = () => SEL && SEL.type === 'text' ? TX().find(x => x.id === SEL.id) : null;
function paneText() {
  const it = selText();
  let h = '<div class="ph"><b>Texte</b><span>' + TX().length + ' im Video</span></div><div class="sec">Neuer Text am Abspielkopf</div><div class="chips">' + Object.entries(TPRESETS).map(([k, p]) => '<button class="chip" data-tnew="' + k + '">+ ' + p.n + '</button>').join('') + '</div>';
  if (TX().length) h += '<div class="sec">Im Video</div>' + TX().slice().sort((a, b) => a.start - b.start).map(x => '<button class="aitem' + (it && it.id === x.id ? ' on' : '') + '" data-tsel="' + x.id + '"><i style="background:#8b5cf6"></i><span>' + esc(x.text.replace(/\n/g, ' ') || '(leer)') + '</span><small>' + fmtT(x.start, false) + '</small></button>').join('');
  if (!it) return h + '<p class="note">Tipp: Antippen eines lila Textblocks in der Zeitleiste wählt ihn aus. Gedrückt halten verschiebt ihn.</p>';
  h += '<div class="sec">Text</div><div class="ktw"><textarea class="kt" id="tx-text" style="min-height:80px">' + esc(it.text) + '</textarea>' + '<button class="micb" data-mic="tx-text" title="Reinsprechen" aria-label="Reinsprechen"><svg class="i" viewBox="0 0 24 24" style="width:24px;height:24px"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>' + '</div>' +
    '<div class="sec">Schrift</div><div class="chips">' + Object.entries(TFONTS).map(([k, f]) => '<button class="chip' + (it.font === k ? ' on' : '') + '" data-tfont="' + k + '">' + f[0] + '</button>').join('') + '</div>' +
    '<div class="sec">Stil</div><div class="chips">' + Object.entries(TSTYLES).map(([k, n]) => '<button class="chip' + (it.style === k ? ' on' : '') + '" data-tstyle="' + k + '">' + n + '</button>').join('') + '</div>' +
    '<div class="sec">Farbe</div><div class="chips">' + TCOLS.map(c => '<button class="sw' + (it.color === c ? ' on' : '') + '" data-tcol="' + c + '" style="background:' + c + '" aria-label="Farbe ' + c + '"></button>').join('') + '</div>' +
    sl('t.size', 'Größe', 0.02, 0.2, 0.005, it.size, null, v => Math.round(v * 100) / 1 + ' %') +
    sl('t.dur', 'Dauer', 0.5, 20, 0.1, +it.dur.toFixed(1), null, FMT.sec) +
    '<div class="sec">Position</div><div class="chips"><button class="chip" data-tpos="0.15">Oben</button><button class="chip" data-tpos="0.5">Mitte</button><button class="chip" data-tpos="0.84">Unten</button></div><p class="note">Oder im Vorschaubild mit dem Finger verschieben.</p>' +
    '<div class="sec">Animation</div><div class="chips">' + Object.entries(TANIMS).map(([k, n]) => '<button class="chip' + (it.anim === k ? ' on' : '') + '" data-tanim="' + k + '">' + n + '</button>').join('') + '</div>' +
    '<div class="row"><button class="btn" data-act="tplayhead">An Abspielkopf</button><button class="btn" data-act="dup">Duplizieren</button><button class="btn" data-act="del">Löschen</button></div>' +
    '<p class="note">Bei Reels und Shorts liegen unten und rechts Knöpfe der App über dem Video. Wichtige Texte deshalb eher in die Mitte oder nach oben.</p>';
  return h;
}
function textRefresh(full) { tcSig = ''; if (!E.playing) render(); if (full) { renderTL(); renderPane(); } }
pane.addEventListener('input', e => { if (e.target.id !== 'tx-text') return; const it = selText(); if (!it) return; it.text = e.target.value; textRefresh(); clearTimeout(pane._tx); pane._tx = setTimeout(() => { commit(); renderTL(); }, 600); });
pane.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset; const it = selText();
  if (d.tnew) { addText(d.tnew); return; }
  if (d.tsel) { SEL = { type: 'text', id: d.tsel }; const x = selText(); if (x && (E.t < x.start || E.t >= x.start + x.dur)) { pause(); requestSeek(x.start + Math.min(0.5, x.dur / 2)); setScroll(E.t * TL.pps); } renderTL(); renderPane(); textRefresh(); return; }
  if (!it) return;
  let ch = true;
  if (d.tfont) it.font = d.tfont; else if (d.tstyle) it.style = d.tstyle; else if (d.tcol) it.color = d.tcol; else if (d.tanim) it.anim = d.tanim; else if (d.tpos) it.y = +d.tpos;
  else if (d.act === 'tplayhead') it.start = clamp(E.t, 0, Math.max(0, total() - 0.2)); else ch = false;
  if (ch) { commit(); textRefresh(true); }
});
// Text im Vorschaubild verschieben
let tdrag = null;
glc.addEventListener('pointerdown', e => {
  if (curTab !== 'text') return; const it = selText(); if (!it || !textState(it, E.t)) return; if (E.playing) pause();
  e.stopImmediatePropagation(); glc.setPointerCapture(e.pointerId); tdrag = { x: e.clientX, y: e.clientY, ox: it.x, oy: it.y, it };
}, true);
glc.addEventListener('pointermove', e => { if (!tdrag) return; const r = glc.getBoundingClientRect(); tdrag.it.x = clamp(tdrag.ox + (e.clientX - tdrag.x) / r.width, 0.05, 0.95); tdrag.it.y = clamp(tdrag.oy + (e.clientY - tdrag.y) / r.height, 0.03, 0.97); textRefresh(); }, true);
const tdEnd = () => { if (!tdrag) return; tdrag = null; commit(); };
glc.addEventListener('pointerup', tdEnd, true); glc.addEventListener('pointercancel', tdEnd, true);
$('#t-text').onclick = () => addText('head');

// ---------- Eigene Stimme aufnehmen (Kommentar über das Video) ----------
const VR = { on: false, stream: null, rec: null, chunks: [], t0: 0, recAt: 0, playAt: 0, an: null, raf: 0, mute: ls.get('vl:vrmute', true), cancel: false };
function vrOverlay(html) { let o = $('#vrov'); if (!o) { o = document.createElement('div'); o.id = 'vrov'; $('#stage').appendChild(o); } o.innerHTML = html; o.hidden = !html; }
async function startVoiceRec() {
  if (VR.on) return stopVoiceRec();
  if (!P.clips.length) { toast('Erst Clips in die Zeitleiste holen.'); return; }
  if (missingKeys().length) { toast('Erst die Videos verbinden (Ordner oder Galerie), dann aufnehmen.'); return; }
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast('Aufnehmen wird von diesem Browser nicht unterstützt.'); return; }
  if (E.t >= total() - 0.3) { requestSeek(0); setScroll(0); }
  pause(); audioInit();
  try { VR.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { toast(e.name === 'NotAllowedError' ? 'Bitte das Mikrofon für das Videolabor erlauben (Schloss-Symbol oben bzw. App-Einstellungen).' : 'Kein Mikrofon gefunden.', 5000); return; }
  VR.on = true; VR.cancel = false; VR.chunks = []; window.VL_BUSY = true; renderPane();
  // Pegelanzeige
  try { const src = AC.createMediaStreamSource(VR.stream); VR.an = AC.createAnalyser(); VR.an.fftSize = 512; src.connect(VR.an); } catch (e) { VR.an = null; }
  for (const n of [3, 2, 1]) { if (!VR.on) return; vrOverlay('<div class="vrcount">' + n + '</div><div class="vrhint">Gleich geht es los: Video läuft ab ' + fmtT(E.t, false) + ' mit, sprich einfach dazu.</div>'); await new Promise(r => setTimeout(r, 800)); }
  if (!VR.on) return;
  const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  VR.rec = new MediaRecorder(VR.stream, mime ? { mimeType: mime, audioBitsPerSecond: 128000 } : {});
  VR.rec.ondataavailable = e => { if (e.data && e.data.size) VR.chunks.push(e.data); };
  VR.rec.onstop = finishVoiceRec;
  await new Promise(r => { VR.rec.onstart = r; VR.rec.start(500); setTimeout(r, 600); });
  VR.recAt = performance.now(); VR.t0 = E.t;
  if (VR.mute && spk) spk.gain.value = 0;
  await play(); VR.playAt = performance.now();
  if (!E.playing) { stopVoiceRec(); return; }
  const lvl = () => {
    if (!VR.on) return; let v = 0; if (VR.an) { const d = new Uint8Array(VR.an.fftSize); VR.an.getByteTimeDomainData(d); for (const x of d) v = Math.max(v, Math.abs(x - 128)); v = Math.min(1, v / 90); }
    const tb = $('#vr-time'), lb = $('#vr-lvl'); if (tb) tb.textContent = 'Aufnahme ' + fmtT(E.t - VR.t0, false); if (lb) lb.style.width = Math.round(v * 100) + '%';
    VR.raf = requestAnimationFrame(lvl);
  };
  vrOverlay('<div class="vrbox"><span class="vrdot"></span><b id="vr-time">Aufnahme 00:00</b><i class="vrlvl"><i id="vr-lvl"></i></i><button class="btn sm" id="vr-stop">Stopp</button><button class="btn sm" id="vr-cancel">Verwerfen</button></div>');
  lvl();
}
function stopVoiceRec(cancel) {
  if (!VR.on) return; VR.on = false; VR.cancel = !!cancel; cancelAnimationFrame(VR.raf); vrOverlay('');
  VR.t1 = E.t; if (E.playing) pause(); if (spk) spk.gain.value = 1;
  if (VR.rec && VR.rec.state !== 'inactive') VR.rec.stop(); else finishVoiceRec();
}
async function finishVoiceRec() {
  if (VR.stream) VR.stream.getTracks().forEach(t => t.stop()); VR.stream = null; window.VL_BUSY = false;
  const chunks = VR.chunks; VR.chunks = []; const rec = VR.rec; VR.rec = null; renderPane();
  if (VR.cancel || !chunks.length) { if (VR.cancel) toast('Aufnahme verworfen'); return; }
  const blob = new Blob(chunks, { type: (rec && rec.mimeType || 'audio/webm').split(';')[0] });
  const n = P.audio.filter(a => a.kind === 'voice' && /^Meine Stimme/.test(a.name)).length + 1; const name = 'Meine Stimme ' + n;
  const id = uid(); idbPut('blobs', id, { blob, name, kind: 'voice' });
  const m = await registerBlob(id, blob, name, 'voice'); if (!m.dur) { toast('Die Aufnahme konnte nicht gelesen werden.'); return; }
  const lead = Math.max(0, (VR.playAt - VR.recAt) / 1000 - 0.05);
  const dur = Math.max(0.2, Math.min(m.dur - lead, (VR.t1 || E.t) - VR.t0 + 0.2));
  const it = { id: uid(), key: m.key, name, kind: 'voice', start: VR.t0, in: lead, dur, vol: 1.2, fin: 0, fout: 0.1 };
  P.audio.push(it); SEL = { type: 'audio', id: it.id }; commit(); renderTL(); showTab('audio');
  toast(name + ' (' + fmtT(dur, false) + ') eingefügt. Musik wird darunter automatisch leiser.', 4000);
}
document.addEventListener('click', e => { if (e.target.id === 'vr-stop') stopVoiceRec(); else if (e.target.id === 'vr-cancel') stopVoiceRec(true); });
$('#t-voice').onclick = startVoiceRec;

// ---------- Musik-Bibliothek ----------
const LIBCAT = { cur: null, playing: null, a: null };
function libStop() { if (LIBCAT.a) { LIBCAT.a.pause(); } LIBCAT.playing = null; }
pane.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.lcat) { LIBCAT.cur = d.lcat; libStop(); renderPane(); return; }
  if (d.lprev) {
    if (LIBCAT.playing === d.lprev) { libStop(); renderPane(); return; }
    if (E.playing) pause(); if (!LIBCAT.a) { LIBCAT.a = new Audio(); LIBCAT.a.onended = () => { LIBCAT.playing = null; if (curTab === 'audio') renderPane(); }; }
    LIBCAT.a.src = 'musik/' + d.lprev + '.mp3'; LIBCAT.a.currentTime = 0; LIBCAT.a.play().catch(() => toast('Vorhören nicht möglich. Bist du online?')); LIBCAT.playing = d.lprev; renderPane(); return;
  }
  if (d.ladd) {
    libStop(); const t = LIBMUSIC.find(x => x.id === d.ladd); if (!t) return; const T = total();
    const it = { id: uid(), key: 'lib:' + t.id, name: t.n, kind: 'music', start: 0, in: 0, dur: T > 0 ? T : t.dur, vol: 0.55, fin: 1, fout: 2.5, loop: true };
    P.audio.push(it); SEL = { type: 'audio', id: it.id }; commit(); renderTL(); renderPane(); toast('„' + t.n + '“ liegt jetzt unter dem ganzen Video'); return;
  }
});
pane.addEventListener('change', e => { if (e.target.dataset.tg === 'a.loop') { const it = P.audio.find(x => SEL && x.id === SEL.id); const m = it && M.get(it.key); if (it && !it.loop && m && m.dur) { it.dur = Math.min(it.dur, m.dur - it.in); commit(); renderTL(); } } });

// ---------- Ansicht, Tastatur, Start ----------
function switchView(v) {
  $$('#vseg button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  $('#lib').hidden = v !== 'lib'; $('#cut').hidden = v !== 'cut'; $('#projv').hidden = v !== 'proj'; $('#ctools').style.visibility = v === 'proj' ? 'hidden' : '';
  if (v === 'proj') { if (E.playing) pause(); scrubEnd(); renderProjects(); return; }
  if (v === 'lib') { queueAllStrips(); }
  if (v === 'cut') { renderTL(); fitCanvas(); renderPane(); updTime(); checkMissing(); if (!E.seekBusy) requestSeek(E.t); } else { if (E.playing) pause(); renderLib(); }
}
$('#vseg').onclick = e => { const b = e.target.closest('button'); if (b) switchView(b.dataset.v); };
function afterChange() { E.t = clamp(E.t, 0, Math.max(0, total() - 0.001)); $('#aspect').value = P.aspect; if (SEL && !P.audio.some(a => a.id === SEL.id)) SEL = null; renderTL(); fitCanvas(); renderPane(); updTime(); checkMissing(); requestSeek(E.t); }
function checkMissing() {
  const miss = missingKeys(); const el = $('#miss');
  if (!miss.length) { el.hidden = true; return; }
  const dirs = [...new Set(miss.map(k => { const m = M.get(k) || PMEDIA[k]; const p = m && m.path || ''; const i = p.lastIndexOf('/'); return i > 0 ? p.slice(0, i) : ''; }).filter(Boolean))];
  el.hidden = false; el.innerHTML = '<span>' + miss.length + (miss.length === 1 ? ' Clip ist' : ' Clips sind') + ' gerade nicht verbunden. Öffne den Ordner' + (dirs.length ? ' <b>' + esc(dirs.slice(0, 2).join(', ')) + '</b>' : '') + ' oder wähle die Videos in der Galerie nochmal aus, dann verbindet sich alles automatisch.</span><button class="btn sm pri" id="miss-open">Ordner öffnen</button><button class="btn sm" id="miss-gal">Galerie</button>';
  $('#miss-open').onclick = pickFolder; $('#miss-gal').onclick = () => $('#in-gal').click();
}
addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select')) return;
  if (e.key === ' ' && !$('#cut').hidden) { e.preventDefault(); E.playing ? pause() : play(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); (e.shiftKey ? $('#b-redo') : $('#b-undo')).click(); }
  else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !$('#cut').hidden) splitAt();
  else if ((e.key === 'Delete' || e.key === 'Backspace') && !$('#cut').hidden) delSel();
  else if (e.key === 'ArrowLeft' && !$('#cut').hidden) { pause(); requestSeek(E.t - (e.shiftKey ? 1 : 1 / 30)); setScroll(E.t * TL.pps); updCurSoon(); }
  else if (e.key === 'ArrowRight' && !$('#cut').hidden) { pause(); requestSeek(E.t + (e.shiftKey ? 1 : 1 / 30)); setScroll(E.t * TL.pps); updCurSoon(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden && E.exporting) toast('Export braucht das Videolabor im Vordergrund.', 5000); });

(async () => {
  $('#aspect').value = P.aspect; undoBtns(); await idbReady;
  // KI-Töne aus dem Speicher holen
  for (const [id, v] of await idbAll('blobs')) { try { await registerBlob(id, v.blob, v.name, v.kind); } catch (e) {} }
  // ältere Version: bisheriges Projekt übernehmen
  if (!PID && (P.clips.length || P.audio.length)) { PID = uid(); ls.set('vl:pid', PID); P.name = P.name || 'Mein erstes Projekt'; lastSnap = JSON.stringify(P); }
  if (PID) { const rec = await idbGet('projects', PID); if (rec) { PMEDIA = rec.media || {}; await registerOffline(PMEDIA); } else await saveProjNow(); }
  projName(); renderLib(); switchView('proj');
})();
window.VL_SAFE_RELOAD = () => !E.exporting && ![...M.values()].some(m => !m.ai && m.file);
window.VL = { openProject, renderProjects, STRIP, waveMp4, P: () => P, E, M, addFiles, switchView, requestSeek, play, pause, total, render, showTab, startExport };
}
