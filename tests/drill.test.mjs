import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAY_LEVELS, EAR_LEVELS, QUALITY_INFO, Round, spell, explain, rootText, practiceShape, fingering, noteLabels, pitchLabel } from "../js/drill.js";
import { parseChord } from "../js/theory.js";

test("chords are spelled with every other letter, as in real sheet music", () => {
  const cases = {
    "C|": "C E G", "C#|": "C# E# G#", "Eb|m": "Eb Gb Bb", "F#|m": "F# A C#", "G#|m": "G# B D#",
    "Bb|m": "Bb Db F", "B|dim": "B D F", "C|aug": "C E G#", "Ab|": "Ab C Eb", "Db|": "Db F Ab",
    "G|7": "G B D F", "C|maj7": "C E G B", "A|m7": "A C E G", "C|sus2": "C D G", "C|sus4": "C F G",
    "C|dim7": "C Eb Gb Bbb", "B|": "B D# F#",
  };
  for (const [k, want] of Object.entries(cases)) {
    const [root, q] = k.split("|");
    assert.equal(spell(root, q).join(" "), want, k);
  }
});

test("explanations give the half-step recipe", () => {
  const e = explain("Am");
  assert.deepEqual(e.notes, ["A", "C", "E"]);
  assert.deepEqual(e.steps, [3, 4]);
  assert.equal(e.path, "A →3→ C →4→ E");
  assert.equal(e.type, "Minor");
});

test("every level chord parses, has an explanation and can be played on the lettered keys", () => {
  for (const lv of PLAY_LEVELS) for (const sym of lv.chords) {
    const c = parseChord(sym);
    assert.ok(QUALITY_INFO[c.quality], sym);
    const { notes } = practiceShape(sym);
    assert.ok(Math.min(...notes) >= 60 && Math.max(...notes) <= 77, sym);
    assert.ok(c.matches(new Set(notes.map((n) => n % 12))), sym);
    assert.equal(fingering(notes).length, notes.length, sym);
  }
  for (const lv of EAR_LEVELS) for (const q of lv.qualities) assert.ok(QUALITY_INFO[q], q);
});

test("practice shapes are root position near middle C when they fit", () => {
  assert.deepEqual(practiceShape("C"), { notes: [60, 64, 67], rootPosition: true });
  assert.deepEqual(practiceShape("Am"), { notes: [69, 72, 76], rootPosition: true });
  const b = practiceShape("B");                         // B4 D#5 F#5 runs past F5: an inversion is used
  assert.equal(b.rootPosition, false);
});

test("right-hand fingering", () => {
  assert.deepEqual(fingering([60, 64, 67]), [1, 3, 5]); // C root position
  assert.deepEqual(fingering([64, 67, 72]), [1, 2, 5]); // C first inversion E G C
  assert.deepEqual(fingering([67, 72, 76]), [1, 3, 5]); // C second inversion G C E
  assert.deepEqual(fingering([67, 71, 74, 77]), [1, 2, 3, 5]);
});

test("keys are labelled with the chord's own spelling", () => {
  const m = noteLabels("Ebm", [63, 66, 70]);
  assert.deepEqual([...m.values()], ["Eb", "Gb", "Bb"]);
  assert.equal(pitchLabel("Eb", 63), "Eb4");
  assert.equal(pitchLabel("B#", 60), "B#3");
});

test("ear roots use the simplest spelling", () => {
  assert.equal(rootText(1, ""), "Db");
  assert.equal(rootText(1, "m"), "C#");
  assert.equal(rootText(8, "m"), "G#");
  assert.equal(rootText(8, ""), "Ab");
});

test("round: covers the pool, never repeats back to back, re-asks misses once", () => {
  let seed = 7;
  const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const r = new Round(["C", "F", "G"], { length: 10, rng });
  const asked = [];
  for (let q = r.next(); q; q = r.next()) {
    asked.push(q);
    r.record(asked.length === 2 ? "wrong" : "right");
  }
  assert.equal(asked.length, 11, "one miss = one extra question");
  for (const c of ["C", "F", "G"]) assert.ok(asked.includes(c));
  for (let i = 1; i < asked.length; i++) assert.notEqual(asked[i], asked[i - 1]);
  const s = r.summary();
  assert.equal(s.asked, 10);
  assert.equal(s.wrong, 1);
  assert.equal(s.score, 90);
  assert.deepEqual(s.missed, [asked[1]]);
  assert.equal(s.passed, true);
});
