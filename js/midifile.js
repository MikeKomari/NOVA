// Minimal Standard MIDI File reader: returns notes with start/duration in seconds.

export function parseMidi(arrayBuffer) {
  const d = new DataView(arrayBuffer);
  let p = 0;
  const str = (n) => { let s = ""; for (let i = 0; i < n; i++) s += String.fromCharCode(d.getUint8(p + i)); p += n; return s; };
  const u32 = () => { const v = d.getUint32(p); p += 4; return v; };
  const u16 = () => { const v = d.getUint16(p); p += 2; return v; };
  const u8 = () => d.getUint8(p++);
  const vlq = () => { let v = 0, b; do { b = u8(); v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };

  if (str(4) !== "MThd") throw new Error("Not a MIDI file");
  const hlen = u32();
  const format = u16(), ntracks = u16(), division = u16();
  p = 8 + hlen;
  if (division & 0x8000) throw new Error("SMPTE-timed MIDI files are not supported");
  const tpq = division;

  const tempos = [{ tick: 0, uspq: 500000 }];
  const raw = []; // {tick, type:'on'|'off', note, vel, track, ch}
  const names = [];
  for (let tr = 0; tr < ntracks && p < d.byteLength; tr++) {
    const id = str(4), len = u32(), end = p + len;
    if (id !== "MTrk") { p = end; continue; }
    let tick = 0, status = 0;
    names[tr] = `Track ${tr + 1}`;
    while (p < end) {
      tick += vlq();
      let b = u8();
      if (b < 0x80) { p--; b = status; } else if (b < 0xf0) status = b; // running status
      const type = b & 0xf0, ch = b & 0x0f;
      if (b === 0xff) {
        const mt = u8(), ml = vlq();
        if (mt === 0x51 && ml === 3) tempos.push({ tick, uspq: (d.getUint8(p) << 16) | (d.getUint8(p + 1) << 8) | d.getUint8(p + 2) });
        if (mt === 0x03) { names[tr] = str(ml).trim() || names[tr]; continue; }
        p += ml;
      } else if (b === 0xf0 || b === 0xf7) {
        p += vlq();
      } else if (type === 0x90 || type === 0x80) {
        const note = u8(), vel = u8();
        raw.push({ tick, type: type === 0x90 && vel > 0 ? "on" : "off", note, vel, track: tr, ch });
      } else if (type === 0xc0 || type === 0xd0) {
        p += 1;
      } else {
        p += 2; // other 2-byte channel messages
      }
    }
    p = end;
  }

  tempos.sort((a, b) => a.tick - b.tick);
  const toSec = (tick) => {
    let sec = 0, last = 0, uspq = 500000;
    for (const t of tempos) {
      if (t.tick > tick) break;
      sec += ((t.tick - last) * uspq) / 1e6 / tpq;
      last = t.tick; uspq = t.uspq;
    }
    return sec + ((tick - last) * uspq) / 1e6 / tpq;
  };

  raw.sort((a, b) => a.tick - b.tick || (a.type === "off" ? -1 : 1));
  const open = new Map();
  const notes = [];
  for (const e of raw) {
    const key = `${e.track}:${e.ch}:${e.note}`;
    if (e.type === "on") {
      if (!open.has(key)) open.set(key, []);
      open.get(key).push(e);
    } else {
      const st = open.get(key)?.shift();
      if (st) notes.push({ note: e.note, start: toSec(st.tick), dur: Math.max(0.05, toSec(e.tick) - toSec(st.tick)), vel: st.vel, track: st.track, ch: st.ch });
    }
  }
  notes.sort((a, b) => a.start - b.start || a.note - b.note);
  const tracks = [...new Set(notes.map((n) => n.track))].map((t) => ({
    index: t, name: names[t], count: notes.filter((n) => n.track === t).length,
    drums: notes.some((n) => n.track === t && n.ch === 9),
  }));
  return { format, notes, tracks, duration: notes.length ? Math.max(...notes.map((n) => n.start + n.dur)) : 0 };
}
