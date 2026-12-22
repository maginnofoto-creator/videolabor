// Videolabor: Nachbearbeitung der Aufnahme.
// Der Browser nimmt in Stücken auf (fragmentiertes MP4 bzw. WebM ohne Längenangabe). Viele Upload-Seiten
// lesen dann nur die Länge des ersten Stücks. Hier wird die Datei ohne Neuberechnung zu einem normalen MP4
// umgepackt (Kopf am Anfang, vollständige Längen- und Bildtabellen) bzw. bei WebM die Länge eingetragen.
(function (root) {
  'use strict';
  const rd = async (blob, o, l) => new DataView(await blob.slice(o, o + l).arrayBuffer());
  const t4 = (dv, p) => String.fromCharCode(dv.getUint8(p), dv.getUint8(p + 1), dv.getUint8(p + 2), dv.getUint8(p + 3));
  function kids(dv, s, e) { const a = []; let p = s; while (p + 8 <= e) { let sz = dv.getUint32(p), hl = 8; if (sz === 1) { sz = Number(dv.getBigUint64(p + 8)); hl = 16; } else if (sz === 0) sz = e - p; if (sz < hl || p + sz > e) break; a.push({ t: t4(dv, p + 4), p, s: p + hl, e: p + sz }); p += sz; } return a; }
  const kid = (dv, b, t) => kids(dv, b.s, b.e).find(x => x.t === t);
  const raw = (dv, b) => new Uint8Array(dv.buffer, dv.byteOffset + b.p, b.e - b.p).slice();

  // --- Schreiben ---
  function box(type, ...parts) { let n = 8; for (const p of parts) n += p.length; const o = new Uint8Array(n); const v = new DataView(o.buffer); v.setUint32(0, n); for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i); let q = 8; for (const p of parts) { o.set(p, q); q += p.length; } return o; }
  function u32s(arr) { const o = new Uint8Array(arr.length * 4); const v = new DataView(o.buffer); arr.forEach((x, i) => v.setUint32(i * 4, x >>> 0)); return o; }
  function full(type, ver, flags, body) { const h = new Uint8Array(4); h[0] = ver; h[1] = (flags >> 16) & 255; h[2] = (flags >> 8) & 255; h[3] = flags & 255; return box(type, h, body); }
  function patchDur(bytes, type, dur) { // mvhd/tkhd/mdhd: Dauer ersetzen (Version 0 oder 1)
    const b = bytes.slice(); const v = new DataView(b.buffer); const ver = b[8];
    const off = { mvhd: ver ? 8 + 4 + 8 + 8 + 4 : 8 + 4 + 4 + 4 + 4, mdhd: ver ? 8 + 4 + 8 + 8 + 4 : 8 + 4 + 4 + 4 + 4, tkhd: ver ? 8 + 4 + 8 + 8 + 4 + 4 : 8 + 4 + 4 + 4 + 4 + 4 }[type];
    if (ver) v.setBigUint64(off, BigInt(Math.round(dur))); else v.setUint32(off, Math.min(0xFFFFFFFF, Math.round(dur)));
    return b;
  }
  const tsOf = (bytes, type) => { const v = new DataView(bytes.buffer, bytes.byteOffset); const ver = bytes[8]; return v.getUint32(ver ? 8 + 4 + 8 + 8 : 8 + 4 + 4 + 4); };

  async function fixMp4(blob) {
    const size = blob.size; let off = 0, moov = null; const moofs = [];
    while (off + 8 <= size) {
      const h = await rd(blob, off, 16); let sz = h.getUint32(0), hl = 8; const t = t4(h, 4);
      if (sz === 1) { sz = Number(h.getBigUint64(8)); hl = 16; } else if (sz === 0) sz = size - off;
      if (sz < 8) break;
      if (t === 'moov') moov = await rd(blob, off, sz);
      else if (t === 'moof') moofs.push({ at: off, dv: await rd(blob, off, sz) });
      off += sz;
    }
    if (!moov || !moofs.length) return null; // nicht fragmentiert: nichts zu tun
    const M = { s: 0, e: moov.byteLength, p: 0 }; const mv = kid(moov, { s: 8, e: moov.byteLength }, 'mvhd');
    const top = { s: 8, e: moov.byteLength };
    const trex = {}; const mvex = kid(moov, top, 'mvex');
    if (mvex) for (const x of kids(moov, mvex.s, mvex.e)) if (x.t === 'trex') { const q = x.s + 4; trex[moov.getUint32(q)] = { dur: moov.getUint32(q + 8), size: moov.getUint32(q + 12), flags: moov.getUint32(q + 16) }; }
    const tracks = [];
    for (const tr of kids(moov, top.s, top.e).filter(x => x.t === 'trak')) {
      const tkhd = kid(moov, tr, 'tkhd'), mdia = kid(moov, tr, 'mdia'); if (!tkhd || !mdia) continue;
      const ver = moov.getUint8(tkhd.s); const id = moov.getUint32(tkhd.s + (ver ? 20 : 12));
      const mdhd = kid(moov, mdia, 'mdhd'), hdlr = kid(moov, mdia, 'hdlr'), minf = kid(moov, mdia, 'minf');
      const stbl = kid(moov, minf, 'stbl'), stsd = kid(moov, stbl, 'stsd');
      const mh = kids(moov, minf.s, minf.e).find(x => /^(vmhd|smhd|nmhd|sthd)$/.test(x.t)), dinf = kid(moov, minf, 'dinf');
      tracks.push({ id, tkhd: raw(moov, tkhd), mdhd: raw(moov, mdhd), hdlr: raw(moov, hdlr), mh: mh ? raw(moov, mh) : null, dinf: dinf ? raw(moov, dinf) : null, stsd: raw(moov, stsd), handler: t4(moov, hdlr.s + 8), samples: [], start: null, def: trex[id] || { dur: 0, size: 0, flags: 0 } });
    }
    const byId = Object.fromEntries(tracks.map(t => [t.id, t]));
    for (const mf of moofs) {
      const dv = mf.dv;
      for (const tf of kids(dv, 8, dv.byteLength).filter(x => x.t === 'traf')) {
        const fh = kid(dv, tf, 'tfhd'); if (!fh) continue; const fl = dv.getUint32(fh.s) & 0xFFFFFF; let q = fh.s + 4; const tr = byId[dv.getUint32(q)]; q += 4; if (!tr) continue;
        let base = mf.at, dDur = tr.def.dur, dSize = tr.def.size, dFlags = tr.def.flags;
        if (fl & 1) { base = Number(dv.getBigUint64(q)); q += 8; } if (fl & 2) q += 4; if (fl & 8) { dDur = dv.getUint32(q); q += 4; } if (fl & 16) { dSize = dv.getUint32(q); q += 4; } if (fl & 32) { dFlags = dv.getUint32(q); q += 4; }
        const dt = kid(dv, tf, 'tfdt'); if (dt && tr.start == null) { const v = dv.getUint8(dt.s); tr.start = v ? Number(dv.getBigUint64(dt.s + 4)) : dv.getUint32(dt.s + 4); }
        let ptr = base;
        for (const ru of kids(dv, tf.s, tf.e).filter(x => x.t === 'trun')) {
          const vf = dv.getUint32(ru.s), rv = vf >>> 24, rf = vf & 0xFFFFFF; let p = ru.s + 4; const n = dv.getUint32(p); p += 4;
          if (rf & 1) { ptr = base + dv.getInt32(p); p += 4; } let first = null; if (rf & 4) { first = dv.getUint32(p); p += 4; }
          for (let i = 0; i < n; i++) {
            let d = dDur, s = dSize, f = (i === 0 && first != null) ? first : dFlags, c = 0;
            if (rf & 0x100) { d = dv.getUint32(p); p += 4; } if (rf & 0x200) { s = dv.getUint32(p); p += 4; } if (rf & 0x400) { f = dv.getUint32(p); p += 4; if (i === 0 && first != null) f = first; } if (rf & 0x800) { c = rv ? dv.getInt32(p) : dv.getUint32(p); p += 4; }
            tr.samples.push({ off: ptr, size: s, dur: Math.max(1, d), sync: !((f >> 16) & 1), cto: c }); ptr += s;
          }
        }
      }
    }
    const used = tracks.filter(t => t.samples.length); if (!used.length) return null;
    const mvRaw = raw(moov, mv), movTs = tsOf(mvRaw, 'mvhd');
    // Reihenfolge der Daten wie im Original (schon verzahnt), neue Positionen danach
    const all = []; used.forEach(t => t.samples.forEach(s => all.push(s))); all.sort((a, b) => a.off - b.off);
    const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32s([512]), new TextEncoder().encode('isomiso2avc1mp41'));
    let maxDurMov = 0;
    const build = (mdatStart) => {
      let pos = mdatStart; for (const s of all) { s.no = pos; pos += s.size; }
      const traks = used.map(t => {
        const ts = tsOf(t.mdhd, 'mdhd'); const md = t.samples.reduce((a, s) => a + s.dur, 0); const st = t.start || 0;
        const durMov = (md + st) / ts * movTs; if (durMov > maxDurMov) maxDurMov = durMov;
        const stts = []; for (const s of t.samples) { const l = stts[stts.length - 1]; if (l && l[1] === s.dur) l[0]++; else stts.push([1, s.dur]); }
        const anyCto = t.samples.some(s => s.cto), neg = t.samples.some(s => s.cto < 0);
        const ctts = []; if (anyCto) for (const s of t.samples) { const l = ctts[ctts.length - 1]; if (l && l[1] === s.cto) l[0]++; else ctts.push([1, s.cto]); }
        const syncs = t.samples.map((s, i) => s.sync ? i + 1 : 0).filter(Boolean);
        const co = new Uint8Array(4 + t.samples.length * 8); const cv = new DataView(co.buffer); cv.setUint32(0, t.samples.length); t.samples.forEach((s, i) => cv.setBigUint64(4 + i * 8, BigInt(s.no)));
        const stbl = box('stbl', t.stsd,
          full('stts', 0, 0, u32s([stts.length, ...stts.flat()])),
          ...(anyCto ? [full('ctts', neg ? 1 : 0, 0, u32s([ctts.length, ...ctts.flat()]))] : []),
          ...(t.handler === 'vide' && syncs.length < t.samples.length ? [full('stss', 0, 0, u32s([syncs.length, ...syncs]))] : []),
          full('stsc', 0, 0, u32s([1, 1, 1, 1])),
          full('stsz', 0, 0, u32s([0, t.samples.length, ...t.samples.map(s => s.size)])),
          full('co64', 0, 0, co));
        const minf = box('minf', ...(t.mh ? [t.mh] : []), ...(t.dinf ? [t.dinf] : []), stbl);
        const mdia = box('mdia', patchDur(t.mdhd, 'mdhd', md), t.hdlr, minf);
        const ed = st > 0 ? box('edts', full('elst', 0, 0, u32s([2, Math.round(st / ts * movTs), 0xFFFFFFFF, 0x00010000, Math.round(md / ts * movTs), 0, 0x00010000]))) : box('edts', full('elst', 0, 0, u32s([1, Math.round(md / ts * movTs), 0, 0x00010000])));
        return box('trak', patchDur(t.tkhd, 'tkhd', durMov), ed, mdia);
      });
      return box('moov', patchDur(mvRaw, 'mvhd', maxDurMov), ...traks);
    };
    const total = all.reduce((a, s) => a + s.size, 0);
    let moovB = build(0); moovB = build(ftyp.length + moovB.length + 16);
    const mh = new Uint8Array(16); const hv = new DataView(mh.buffer); hv.setUint32(0, 1); mh.set([109, 100, 97, 116], 4); hv.setBigUint64(8, BigInt(total + 16));
    const parts = [ftyp, moovB, mh]; let rs = -1, re = -1;
    for (const s of all) { if (s.off === re) re += s.size; else { if (rs >= 0) parts.push(blob.slice(rs, re)); rs = s.off; re = s.off + s.size; } }
    if (rs >= 0) parts.push(blob.slice(rs, re));
    return new Blob(parts, { type: 'video/mp4' });
  }

  // --- WebM: fehlende Länge eintragen ---
  async function fixWebm(blob, ms) {
    const head = new Uint8Array(await blob.slice(0, Math.min(blob.size, 1 << 16)).arrayBuffer());
    const vint = p => { const b = head[p]; let l = 1, m = 0x80; while (l <= 8 && !(b & m)) { l++; m >>= 1; } let v = b & (m - 1); for (let i = 1; i < l; i++) v = v * 256 + head[p + i]; return { l, v, unk: v === Math.pow(2, 7 * l) - 1 }; };
    const id = p => { const b = head[p]; const l = b & 0x80 ? 1 : b & 0x40 ? 2 : b & 0x20 ? 3 : 4; let v = 0; for (let i = 0; i < l; i++) v = v * 256 + head[p + i]; return { l, v }; };
    let p = 0; let e = id(p); if (e.v !== 0x1A45DFA3) return null; p += e.l; let s = vint(p); p += s.l + s.v;
    e = id(p); if (e.v !== 0x18538067) return null; p += e.l; s = vint(p); p += s.l;
    while (p < head.length - 12) {
      e = id(p); const sz = vint(p + e.l); const dStart = p + e.l + sz.l;
      if (e.v === 0x1549A966) {
        let q = dStart; const end = dStart + sz.v;
        while (q < end) { const ce = id(q), cs = vint(q + ce.l); if (ce.v === 0x4489) { const dv = new DataView(head.buffer); const ds = q + ce.l + cs.l; if (cs.v === 8) dv.setFloat64(ds, ms); else if (cs.v === 4) dv.setFloat32(ds, ms); return new Blob([head.slice(0, head.length), blob.slice(head.length)], { type: blob.type }); } q += ce.l + cs.l + cs.v; }
        const du = new Uint8Array(11); du.set([0x44, 0x89, 0x88]); new DataView(du.buffer).setFloat64(3, ms);
        const nsz = new Uint8Array(8); let n = sz.v + 11; nsz[0] = 1; for (let i = 7; i >= 1; i--) { nsz[i] = n & 255; n = Math.floor(n / 256); }
        return new Blob([head.slice(0, p + e.l), nsz, head.slice(dStart, end), du, head.slice(end), blob.slice(head.length)], { type: blob.type });
      }
      if (sz.unk) return null; p = dStart + sz.v;
    }
    return null;
  }
  async function finalize(blob, durSec) {
    try {
      if (/mp4/.test(blob.type)) return (await fixMp4(blob)) || blob;
      if (/webm/.test(blob.type)) return (await fixWebm(blob, durSec * 1000)) || blob;
    } catch (e) { console.warn('Nachbearbeitung fehlgeschlagen', e); }
    return blob;
  }
  root.VLFix = { finalize, fixMp4, fixWebm };
})(typeof window !== 'undefined' ? window : globalThis);
