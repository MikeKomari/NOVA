import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSong } from "../js/theory.js";
import { BUILTIN } from "../js/songs.js";
import { accompaniment, guessScale, lyricLines, lineIndexAt, fillOf, chordAt, KaraokePlayer, STYLES } from "../js/karaoke.js";
import { detectPitch, freqToMidi, nearestInScale, correctionFor, detectOnsets, encodeWav, reverbImpulse } from "../js/pitch.js";

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

// ---------------------------------------------------------------- lyrics in the song format
test("lyric parts line up with the chords above", () => {
  const s = parseSong("bpm: 60\n[Verse]\nC G:2 Am:2\n> Hello | dark_ness | my");
  assert.equal(s.lyrics.length, 1);
  const w = s.lyrics[0].words;
  assert.deepEqual(w.map((x) => x.text), ["Hello", "dark", "ness", "my"]);
  assert.deepEqual(w.map((x) => x.t), [0, 4, 5, 6]);
  assert.deepEqual(w.map((x) => x.beats), [4, 1, 1, 2]);
  assert.deepEqual(w.map((x) => x.space), [false, true, false, true]);
  assert.equal(s.lyrics[0].section, "Verse");
  assert.equal(s.lyrics[0].beats, 8);
});

test("one lyric part spans the whole chord line", () => {
  const s = parseSong("C G\n> one two three four");
  assert.deepEqual(s.lyrics[0].words.map((x) => x.t), [0, 2, 4, 6]);
});

test("Chinese lyrics get one slot per character, punctuation stays attached", () => {
  const s = parseSong("C\n> 你问我，爱你");
  assert.deepEqual(s.lyrics[0].words.map((x) => x.text), ["你", "问", "我，", "爱", "你"]);
  assert.ok(s.lyrics[0].words.every((x) => !x.space));
});

test("empty lyric parts leave that chord silent", () => {
  const s = parseSong("C G Am F\n> la | | la |");
  assert.deepEqual(s.lyrics[0].words.map((x) => x.t), [0, 8]);
});

test("lyric mistakes give a helpful error", () => {
  assert.throws(() => parseSong("C G Am\n> a | b"), /2 parts but the chord line above has 3 chords/);
  assert.throws(() => parseSong("> hello\nC"), /under a chord line/);
  assert.throws(() => parseSong("C\n> a\n> b"), /under a chord line/);
  assert.throws(() => parseSong("C\n[Chorus]\n> a"), /under a chord line/);
});

test("songs without lyrics still parse, built-in lyrics line up", () => {
  assert.deepEqual(parseSong("C G").lyrics, []);
  for (const b of BUILTIN) parseSong(b.text);
  assert.ok(parseSong(BUILTIN.find((b) => b.id === "twinkle").text).lyrics.length >= 3);
});

// ---------------------------------------------------------------- backing piano
test("every style plays inside its chord and skips rests", () => {
  const s = parseSong("bpm: 60\nbeats: 4\nC - G:2 Am:2");
  for (const style of Object.keys(STYLES)) {
    const notes = accompaniment(s, style);
    assert.ok(notes.length > 0, style);
    assert.ok(!notes.some((n) => n.start >= 4 - 1e-9 && n.start < 8), `${style} played during the rest`);
    for (const n of notes) assert.ok(n.start + n.dur <= 12 + 1e-9, `${style} rang past the end`);
    // Notes in the G bar are G major chord tones.
    for (const n of notes.filter((x) => x.start >= 8 && x.start < 10)) assert.ok([7, 11, 2].includes(n.note % 12), style);
    for (let i = 1; i < notes.length; i++) assert.ok(notes[i].start >= notes[i - 1].start, `${style} not sorted`);
  }
});

test("arpeggio starts each bar on the bass and moves in eighths", () => {
  const notes = accompaniment(parseSong("bpm: 60\nC"), "arpeggio");
  assert.equal(notes.length, 8);
  assert.deepEqual(notes.map((n) => n.start), [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5]);
  assert.equal(notes[0].note, Math.min(...notes.map((n) => n.note)));
});

test("key guess", () => {
  assert.equal(guessScale(parseSong("C G Am F")).tonic, 0);
  assert.equal(guessScale(parseSong("G D Em C")).tonic, 7);
  assert.equal(guessScale(parseSong("Am F C G")).tonic, 0); // A minor shares C major's notes
  assert.deepEqual(guessScale(parseSong("D G A D")).pcs, [2, 4, 6, 7, 9, 11, 1]);
});

test("lyric line and fill at a time", () => {
  const s = parseSong("bpm: 60\nC\n> a b\nG\nC\n> c");
  const lines = lyricLines(s);
  assert.deepEqual(lines.map((l) => l.t), [0, 8]);
  assert.equal(lineIndexAt(lines, -2), -1);
  assert.equal(lineIndexAt(lines, -0.5), 0); // shown a moment early
  assert.equal(lineIndexAt(lines, 6), 0);    // stays up through the gap
  assert.equal(lineIndexAt(lines, 7.5), 1);
  const w = lines[0].words[1];
  assert.equal(fillOf(w, 1), 0);
  near(fillOf(w, 3), 0.5);
  assert.equal(fillOf(w, 9), 1);
  assert.equal(chordAt(s, 4.5).name(), "G");
  assert.equal(chordAt(s, -1), null);
});

// ---------------------------------------------------------------- player clock
function rig(text = "bpm: 60\nbeats: 4\nC G") {
  const ctx = { currentTime: 0 };
  const booked = [], clicks = [], stopped = [];
  const sink = {
    ctx,
    note(note, vel, when, dur) { const h = { note, when, dur, endsAt: when + dur + 1, stop: (t) => stopped.push({ note, t }) }; booked.push(h); return h; },
    click(accent, when) { clicks.push({ accent, when }); },
  };
  const p = new KaraokePlayer(sink);
  p.load(parseSong(text), "pad");
  const run = (secs) => { for (let t = 0; t < secs; t += 0.01) { ctx.currentTime += 0.01; p.tick(); } };
  return { p, ctx, booked, clicks, stopped, run };
}

test("one count-in bar of clicks, then the piano on the beat", () => {
  const { p, booked, clicks, run } = rig();
  assert.equal(p.pos, -4);
  p.play();
  run(4.5);
  assert.equal(clicks.length, 4);
  assert.ok(clicks[0].accent && !clicks[1].accent);
  near(clicks[1].when - clicks[0].when, 1, 1e-6);
  const first = booked[0];
  near(first.when - clicks[0].when, 4, 1e-6); // first chord one bar after the first click
  assert.ok(booked.every((n) => n.when >= clicks[3].when));
});

test("song time and audio time map both ways", () => {
  const { p, ctx } = rig();
  ctx.currentTime = 10;
  p.play();
  near(p.songTimeAt(p.ctxTimeAt(2.5)), 2.5);
  near(p.ctxTimeAt(0) - p.ctxTimeAt(-4), 4);
});

test("pause silences, resumes where it left off, seek and finish", () => {
  const { p, ctx, booked, stopped, run } = rig();
  let done = 0;
  p.onFinish = () => done++;
  p.play();
  run(5);
  const at = p.pos;
  p.pause();
  assert.ok(stopped.length > 0);
  ctx.currentTime += 3; // time passes while paused
  near(p.pos, at);
  const before = booked.length;
  p.play();
  run(0.2);
  near(p.pos, at + 0.2, 0.06);
  p.seek(4);
  run(0.1);
  assert.ok(booked.slice(before).some((n) => n.note % 12 === 7), "G chord after seeking to bar 2");
  run(6);
  assert.equal(done, 1);
  assert.ok(p.finished);
  p.play(); // replay from the top
  near(p.pos, -4, 0.06);
});

test("metronome clicks through the song only when on", () => {
  const a = rig(); a.p.play(); a.run(9);
  assert.equal(a.clicks.length, 4);
  const b = rig(); b.p.metronome = true; b.p.play(); b.run(14);
  assert.equal(b.clicks.length, 12);
});

// ---------------------------------------------------------------- voice maths
const sine = (hz, sr, n, amp = 0.5) => Float32Array.from({ length: n }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / sr));

test("pitch detection on clean tones", () => {
  const sr = 24000;
  for (const hz of [98, 220, 440, 660]) {
    const f = detectPitch(sine(hz, sr, 1024), sr);
    assert.ok(Math.abs(freqToMidi(f) - freqToMidi(hz)) < 0.1, `${hz} Hz read as ${f}`);
  }
  assert.equal(detectPitch(sine(220, sr, 1024, 0.001), sr), 0); // too quiet
  let seed = 1;
  const noise = Float32Array.from({ length: 1024 }, () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5);
  assert.equal(detectPitch(noise, sr), 0);
});

test("snap to the scale, gently", () => {
  const C = [0, 2, 4, 5, 7, 9, 11];
  assert.equal(nearestInScale(60.8, C), 60); // C# isn't in C major: goes to the closer of C and D
  assert.equal(nearestInScale(61.6, C), 62);
  assert.equal(nearestInScale(61.2, null), 61);
  assert.equal(correctionFor(60.05, C, 1), 0); // already in tune: left alone
  near(correctionFor(60.4, C, 0.5), -0.2);
});

test("claps found within a few ms", () => {
  const sr = 48000;
  const x = new Float32Array(sr * 2);
  let seed = 7;
  for (let i = 0; i < x.length; i++) x[i] = (((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5) * 0.004; // room noise
  const at = [0.3, 0.8, 1.31];
  for (const t of at) for (let i = 0; i < 400; i++) x[Math.round(t * sr) + i] += 0.6 * Math.exp(-i / 80) * (i % 2 ? 1 : -1);
  const found = detectOnsets(x, sr);
  assert.equal(found.length, 3);
  found.forEach((t, i) => assert.ok(Math.abs(t - at[i]) < 0.006, `${t} vs ${at[i]}`));
});

test("wav file header and samples", () => {
  const buf = encodeWav([Float32Array.of(0, 1, -1), Float32Array.of(0.5, 0, 0)], 48000);
  const v = new DataView(buf);
  assert.equal(buf.byteLength, 44 + 3 * 2 * 2);
  assert.equal(String.fromCharCode(...new Uint8Array(buf, 0, 4)), "RIFF");
  assert.equal(v.getUint16(22, true), 2);
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getInt16(44 + 4, true), 32767);  // frame 1, left
  assert.equal(v.getInt16(44 + 8, true), -32768); // frame 2, left
  assert.equal(v.getInt16(44 + 2, true), 16383);  // frame 0, right
});

test("reverb tail decays and is repeatable", () => {
  const [l] = reverbImpulse(8000, 1);
  const [l2] = reverbImpulse(8000, 1);
  assert.deepEqual(l, l2);
  const energy = (a, b) => l.subarray(a, b).reduce((s, x) => s + x * x, 0);
  assert.ok(energy(100, 2000) > 10 * energy(6000, 8000));
});
