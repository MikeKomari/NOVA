// Music theory: chord parsing, matching, voicings, song text format.

export const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const NOTE_PC = {};
SHARP.forEach((n, i) => (NOTE_PC[n] = i));
FLAT.forEach((n, i) => (NOTE_PC[n] = i));
Object.assign(NOTE_PC, { Cb: 11, Fb: 4, "E#": 5, "B#": 0 });

export const QUALITIES = {
  "": [0, 4, 7], m: [0, 3, 7], dim: [0, 3, 6], aug: [0, 4, 8],
  sus2: [0, 2, 7], sus4: [0, 5, 7], "7": [0, 4, 7, 10], maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10], "6": [0, 4, 7, 9], m6: [0, 3, 7, 9], add9: [0, 2, 4, 7],
  m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], "7sus4": [0, 5, 7, 10], "9": [0, 4, 7, 10, 2],
};
const ALIASES = {
  maj: "", M: "", min: "m", "-": "m", mi: "m", sus: "sus4", M7: "maj7", Maj7: "maj7",
  ma7: "maj7", min7: "m7", "-7": "m7", "°": "dim", o: "dim", "+": "aug", "ø": "m7b5",
  "m7-5": "m7b5", "7-5": "m7b5", dom7: "7", "2": "sus2", add2: "add9", "o7": "dim7",
  "°7": "dim7", "11": "7sus4", "7sus": "7sus4",
};
const FLAT_ROOTS = new Set([1, 3, 5, 8, 10]); // prefer Db Eb F Ab Bb spellings for these roots

export const pcName = (pc, flats = false) => (flats ? FLAT : SHARP)[((pc % 12) + 12) % 12];
export const midiName = (n) => `${pcName(n)}${Math.floor(n / 12) - 1}`;

export class Chord {
  constructor(root, quality, bass = null) {
    this.root = root; this.quality = quality; this.bass = bass;
  }
  get pcs() { return new Set(QUALITIES[this.quality].map((i) => (this.root + i) % 12)); }
  get required() {
    let ivs = QUALITIES[this.quality];
    if (ivs.length >= 4) ivs = ivs.filter((i) => i !== 7); // 5th is optional in 4+ note chords
    return new Set(ivs.map((i) => (this.root + i) % 12));
  }
  name() {
    const useFlat = FLAT_ROOTS.has(this.root) && this.root !== 1; // Eb Ab Bb (F has no accidental); keep C#, F#
    let s = pcName(this.root, useFlat) + this.quality;
    if (this.bass !== null) s += "/" + pcName(this.bass, useFlat);
    return s;
  }
  transpose(n) {
    const t = (x) => (((x + n) % 12) + 12) % 12;
    return new Chord(t(this.root), this.quality, this.bass === null ? null : t(this.bass));
  }
  /** Held pitch classes form this chord, in any octave or inversion. */
  matches(held) {
    if (!held.size) return false;
    const allowed = this.pcs;
    if (this.bass !== null) allowed.add(this.bass);
    for (const p of this.required) if (!held.has(p)) return false;
    for (const p of held) if (!allowed.has(p)) return false;
    return true;
  }
  /** Shape that fits on the lettered keys [lo, hi], closest to root position. */
  playable(lo, hi) {
    const ivs = [...new Set(QUALITIES[this.quality].map((i) => i % 12))].sort((a, b) => a - b);
    let first = null;
    for (let inv = 0; inv < ivs.length; inv++) {
      const order = ivs.slice(inv).concat(ivs.slice(0, inv).map((i) => i + 12));
      const bottomPc = (this.root + order[0]) % 12;
      const bottom = lo + ((((bottomPc - lo) % 12) + 12) % 12);
      const notes = order.map((i) => bottom + (i - order[0]));
      if (notes[notes.length - 1] <= hi) return notes;
      if (!first) first = notes;
    }
    return first;
  }
  /** Fuller sound for auto-played chords: bass note + close voicing around `around`. */
  voicing(around = 60) {
    let r = around + ((((this.root - around) % 12) + 12) % 12);
    if (r - around > 6) r -= 12;
    const notes = QUALITIES[this.quality].map((i) => r + (i % 12) + (i >= 12 ? 12 : 0));
    const bassPc = this.bass ?? this.root;
    const d = (((r - bassPc) % 12) + 12) % 12;
    return [r - (d || 12), ...notes];
  }
}

export function parseChord(text) {
  let t = text.trim();
  if (!t) throw new Error("empty chord");
  let bass = null;
  if (t.includes("/")) {
    const [head, b] = t.split("/");
    t = head;
    const bn = b.trim();
    const key = bn.length > 1 && "#b".includes(bn[1]) ? bn[0].toUpperCase() + bn[1] : bn[0]?.toUpperCase();
    if (!(key in NOTE_PC)) throw new Error(`bad bass note in "${text}"`);
    bass = NOTE_PC[key];
  }
  const head = t[0].toUpperCase();
  if (!"ABCDEFG".includes(head)) throw new Error(`"${text}" must start with A-G`);
  let rootTxt = head, rest = t.slice(1);
  if ("#b♯♭".includes(t[1] ?? "x")) { rootTxt += "#♯".includes(t[1]) ? "#" : "b"; rest = t.slice(2); }
  rest = rest.replace(/[()]/g, "");
  const q = ALIASES[rest] ?? rest;
  if (!(q in QUALITIES)) throw new Error(`unknown chord type "${rest}" in "${text}"`);
  return new Chord(NOTE_PC[rootTxt], q, bass);
}

export function identifyChord(held) {
  if (held.size < 3) return null;
  for (const q of Object.keys(QUALITIES))
    for (let r = 0; r < 12; r++) {
      const c = new Chord(r, q);
      const p = c.pcs;
      if (p.size === held.size && [...held].every((x) => p.has(x))) return c;
    }
  return null;
}

const CJK = /[぀-ヿ㐀-鿿가-힯豈-﫿]/;

/**
 * Lyrics for one chord line. `parts` split by "|" line up with the line's chords one to one;
 * a single part spans the whole line. Inside a part every syllable gets an equal share of time:
 * words split on spaces, "_" splits a word into syllables without a space (Twin_kle), and
 * Chinese/Japanese/Korean text gets one slot per character.
 * Returns syllables {t, beats, text, space} in beats (space = a space goes before it).
 */
function lyricSyllables(text, chordLine, li) {
  const parts = text.split("|");
  let spans;
  if (parts.length === 1) {
    const first = chordLine[0], last = chordLine[chordLine.length - 1];
    spans = [{ t: first.t, beats: last.t + last.beats - first.t }];
  } else if (parts.length === chordLine.length) {
    spans = chordLine.map((e) => ({ t: e.t, beats: e.beats }));
  } else {
    throw new Error(`line ${li + 1}: lyrics have ${parts.length} parts but the chord line above has ${chordLine.length} chords (use one part, or one per chord)`);
  }
  const out = [];
  parts.forEach((part, i) => {
    const syl = [];
    for (const word of part.trim().split(/\s+/).filter(Boolean)) {
      const pieces = CJK.test(word) ? [...word].reduce((acc, ch) => {
        // Keep punctuation and Latin runs attached to the character before them.
        if (acc.length && !CJK.test(ch)) acc[acc.length - 1] += ch; else acc.push(ch);
        return acc;
      }, []) : word.split("_").filter(Boolean);
      pieces.forEach((p, k) => syl.push({ text: p, space: k === 0 && !CJK.test(p) }));
    }
    const { t, beats } = spans[i];
    syl.forEach((s, k) => out.push({ ...s, t: t + (k * beats) / syl.length, beats: beats / syl.length }));
  });
  if (out.length) out[0].space = false;
  return out;
}

/**
 * Song text format:
 *   title: Name          (also: artist, bpm, beats, note, recording = semitones to match the record)
 *   [Verse]              section heading
 *   C Em:2 F*2 -         chords; ":n" = n beats, "*n" = n bars, "-" = rest bar
 *   > Hello | darkness   lyrics for the chord line above (one part, or one part per chord)
 */
export function parseSong(text) {
  const song = { title: "Untitled", artist: "", bpm: 80, beats: 4, note: "", recording: 0, events: [], sections: [], lyrics: [] };
  let section = "";
  let t = 0;
  let chordLine = null; // events of the last chord line, for the lyrics under it
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, li) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return; // "#" lines are comments (C# inside a line is a chord)
    if (line.startsWith(">")) {
      if (!chordLine) throw new Error(`line ${li + 1}: lyrics must come under a chord line`);
      const words = lyricSyllables(line.slice(1), chordLine, li);
      const first = chordLine[0], last = chordLine[chordLine.length - 1];
      if (words.length) song.lyrics.push({ t: first.t, beats: last.t + last.beats - first.t, section, words });
      chordLine = null; // one lyric line per chord line
      return;
    }
    const meta = line.match(/^(title|artist|bpm|beats|note|recording)\s*:\s*(.*)$/i);
    if (meta) {
      const k = meta[1].toLowerCase(), v = meta[2].trim();
      song[k] = ["bpm", "beats", "recording"].includes(k) ? Number(v) : v;
      if ((k === "bpm" && !(song.bpm >= 20 && song.bpm <= 300)) || (k === "beats" && !(song.beats >= 1 && song.beats <= 12)))
        throw new Error(`line ${li + 1}: bad ${k}`);
      return;
    }
    const sec = line.match(/^\[(.+)\]$/);
    if (sec) { section = sec[1].trim(); song.sections.push({ name: section, t }); chordLine = null; return; }
    chordLine = [];
    for (const tok of line.replace(/\|/g, " ").split(/\s+/).filter(Boolean)) {
      let name = tok, beats = song.beats;
      let m;
      if ((m = tok.match(/^(.*):(\d+(\.\d+)?)$/))) { name = m[1]; beats = Number(m[2]); }
      else if ((m = tok.match(/^(.*)\*(\d+(\.\d+)?)$/))) { name = m[1]; beats = Number(m[2]) * song.beats; }
      if (!(beats > 0)) throw new Error(`line ${li + 1}: bad length "${tok}"`);
      let chord = null;
      if (!["-", "N.C.", "NC", "x"].includes(name)) {
        try { chord = parseChord(name); } catch (e) { throw new Error(`line ${li + 1}: ${e.message}`); }
      }
      const ev = { t, beats, chord, section };
      song.events.push(ev);
      chordLine.push(ev);
      t += beats;
    }
  });
  if (!song.events.length) throw new Error("no chords found");
  song.totalBeats = t;
  return song;
}

export function transposeSong(song, n) {
  if (!n) return song;
  return { ...song, events: song.events.map((e) => ({ ...e, chord: e.chord ? e.chord.transpose(n) : null })) };
}

/** Distinct chord names in order of first appearance (for lanes). */
export function palette(song) {
  const seen = new Map();
  for (const e of song.events) if (e.chord && !seen.has(e.chord.name())) seen.set(e.chord.name(), e.chord);
  return [...seen.values()];
}
