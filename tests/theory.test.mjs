import { test } from "node:test";
import assert from "node:assert/strict";
import { parseChord, parseSong, identifyChord, transposeSong, palette } from "../js/theory.js";
import { parseMidi } from "../js/midifile.js";
import { BUILTIN } from "../js/songs.js";

const pcs = (...names) => new Set(names.map((n) => parseChord(n).root));

test("parse common chords", () => {
  assert.deepEqual([...parseChord("Am").pcs].sort(), [0, 4, 9]);
  assert.deepEqual([...parseChord("F#m").pcs].sort((a, b) => a - b), [1, 6, 9]);
  assert.equal(parseChord("Bb").name(), "Bb");
  assert.equal(parseChord("Abmaj7").name(), "Abmaj7");
  assert.equal(parseChord("C#").name(), "C#");
  assert.equal(parseChord("Dm7-5").quality, "m7b5");
  assert.throws(() => parseChord("H"));
});

test("matching any inversion", () => {
  const c = parseChord("C");
  assert.ok(c.matches(pcs("E", "G", "C")));
  assert.ok(!c.matches(pcs("C", "E")));
  assert.ok(parseChord("G7").matches(pcs("G", "B", "F")));
  assert.ok(parseChord("G/B").matches(pcs("G", "B", "D")));
});

test("identify", () => {
  assert.equal(identifyChord(pcs("A", "C", "E")).name(), "Am");
  assert.equal(identifyChord(pcs("C", "E")), null);
});

test("playable voicing stays on lettered keys", () => {
  for (const n of "C C# D Eb E F F# G Ab A Bb B Cm Bm Fm Abmaj7 E7".split(" ")) {
    const v = parseChord(n).playable(60, 77);
    assert.ok(Math.min(...v) >= 60 && Math.max(...v) <= 77, n);
    assert.ok(parseChord(n).matches(new Set(v.map((x) => x % 12))), n);
  }
});

test("song format", () => {
  const s = parseSong("title: T\nbpm: 90\n[Verse]\nC G:2 Am:2 | F*2 -\n# comment\nC#m");
  assert.equal(s.title, "T");
  assert.deepEqual(s.events.map((e) => e.beats), [4, 2, 2, 8, 4, 4]);
  assert.equal(s.events[4].chord, null);
  assert.equal(s.events[5].chord.name(), "C#m");
  assert.equal(s.sections[0].name, "Verse");
  assert.equal(transposeSong(s, 2).events[0].chord.name(), "D");
  assert.throws(() => parseSong("bpm: 5\nC"));
});

test("all built-in songs parse", () => {
  for (const b of BUILTIN) {
    const s = parseSong(b.text);
    assert.ok(s.events.length > 3, b.id);
    assert.ok(palette(s).length <= 20, b.id + " has too many distinct chords for lanes");
  }
});

test("midi parser", () => {
  // Format 0, 96 ticks/quarter, tempo 120: C4 for a quarter, then E4+G4 together for a half.
  const bytes = [
    ..."MThd".split("").map((c) => c.charCodeAt(0)), 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    ..."MTrk".split("").map((c) => c.charCodeAt(0)),
  ];
  const ev = [
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20,
    0x00, 0x90, 60, 100, 0x60, 0x80, 60, 0,
    0x00, 0x90, 64, 90, 0x00, 67, 90, // running status
    0x81, 0x40, 0x80, 64, 0, 0x00, 0x80, 67, 0,
    0x00, 0xff, 0x2f, 0x00,
  ];
  const all = new Uint8Array([...bytes, 0, 0, 0, ev.length, ...ev]);
  const m = parseMidi(all.buffer);
  assert.equal(m.notes.length, 3);
  assert.equal(m.notes[0].note, 60);
  assert.ok(Math.abs(m.notes[0].dur - 0.5) < 1e-6);
  assert.ok(Math.abs(m.notes[1].start - 0.5) < 1e-6);
  assert.ok(Math.abs(m.notes[2].dur - 1.0) < 1e-6);
});
