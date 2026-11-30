import { test } from "node:test";
import assert from "node:assert/strict";
import { Engine, chartFromSong, chartFromMidi, sectionRanges } from "../js/engine.js";
import { parseSong } from "../js/theory.js";

// A fake piano that records what was booked on a fake audio clock (seconds, tied to the fake page clock).
function fakePiano() {
  return {
    ctx: { currentTime: 0 }, clicks: [], played: [],
    click(accent, t) { this.clicks.push(t); },
    playScheduled(n, v, t) { this.played.push({ n, t }); },
    chord() {}, chordOff() {}, resume() {},
  };
}

// 60 bpm, 4/4: one beat = 1 s, one bar = 4 s. Chords at 0, 4, 8, 12 s.
const FOUR = "bpm: 60\nbeats: 4\nC G Am F";

function rig(chart, opts = {}) {
  let clock = 1000;
  const piano = fakePiano();
  const input = { base: 60, held: new Set(), midiDevice: false };
  const e = new Engine(piano, input, { now: () => clock });
  e.load(chart);
  Object.assign(e, opts);
  e.reset();
  const step = () => { clock += 5; piano.ctx.currentTime = clock / 1000; e.update(clock); };
  const r = {
    e, piano, input,
    get clock() { return clock; },
    start() { e.toggle(); },
    /** Run frames until the song clock reaches `t` (song seconds). */
    to(t) { let guard = 0; while (e.pos < t - 1e-9 && guard++ < 1e6) step(); },
    /** Run frames until the loop wraps back to its start. */
    nextPass() { const n = e.passes; let guard = 0; while (e.passes === n && guard++ < 1e6) step(); },
    /** Run frames for `ms` of real time. */
    wait(ms) { const end = clock + ms; while (clock < end) step(); },
  };
  return r;
}
const songChart = (text) => chartFromSong(parseSong(text));

test("tap timing is graded in real time: perfect, good, ok, miss", () => {
  const r = rig(songChart(FOUR), { wait: false, metronome: false });
  r.start();
  r.to(0); r.e.tap("Space", r.clock);                 // on the beat
  r.to(4.1); r.e.tap("Space", r.clock);               // 100 ms late
  r.to(8.2); r.e.tap("Space", r.clock);               // 200 ms late
  r.to(12.5);                                         // never tapped
  assert.deepEqual(r.e.chart.targets.map((t) => t.result), ["perfect", "good", "ok", "miss"]);
  assert.equal(r.e.stats.combo, 0);
  assert.equal(r.e.stats.best, 3);
});

test("grading window scales with speed: 100 ms late at half speed is still 100 ms", () => {
  const r = rig(songChart(FOUR), { wait: false, metronome: false, speed: 0.5 });
  r.start();
  r.to(0.05); r.e.tap("Space", r.clock);              // 0.05 song-s = 100 ms real at 50%
  assert.equal(r.e.chart.targets[0].result, "good");
});

test("wait mode stops on the block and grades by reaction time", () => {
  const r = rig(songChart(FOUR), { wait: true, metronome: false });
  r.start();
  r.to(0);
  r.wait(2000);
  assert.equal(r.e.pos, 0, "song clock holds at the block");
  assert.ok(r.e.waiting);
  r.e.tap("Space", r.clock);
  assert.equal(r.e.chart.targets[0].result, "ok");    // took 2 s
  r.wait(100);
  assert.ok(r.e.pos > 0.09 && r.e.pos < 0.11, "clock resumes from where it stopped, not by the time spent waiting");
});

test("wait mode books no sound past the block it may stop on", () => {
  const r = rig(songChart(FOUR), { wait: true, metronome: true });
  r.start();
  r.to(0); r.wait(3000);                              // sitting on chord 1 (t = 0)
  r.e.tap("Space", r.clock);
  r.to(4); r.wait(3000);                              // sitting on chord 2 (t = 4)
  const ctxAtBlock = (r.clock - 3000) / 1000;
  assert.ok(r.piano.clicks.length > 0);
  assert.ok(Math.max(...r.piano.clicks) <= ctxAtBlock + 0.006, "no click booked after the waiting block");
});

test("lag: sounds start early by the calibrated lag", () => {
  const lag = 200;
  const r = rig(songChart(FOUR), { wait: false, metronome: true, lagMs: lag });
  const t0 = r.clock, pos0 = r.e.pos;
  r.start();
  r.to(5);
  // Real (page) time at which the song clock reads 4 s, in audio-clock seconds:
  const beat4 = (t0 + (4 - pos0) * 1000) / 1000;
  const booked = r.piano.clicks.find((c) => Math.abs(c - (beat4 - lag / 1000)) < 0.01);
  assert.ok(booked !== undefined, `click for beat 4 should be booked ${lag} ms early`);
  assert.ok(pos0 < -4, "pre-roll leaves room to start the first count-in click early");
});

test("lanes: the wrong chord counts as wrong and breaks the combo", () => {
  const r = rig(songChart(FOUR), { wait: false, metronome: false, mode: "lanes" });
  r.start();
  r.to(0); r.e.lane("Digit1", r.clock);               // palette[0] = C, right
  r.to(4); r.e.lane("Digit1", r.clock);               // C again, but G is due
  assert.equal(r.e.stats.wrong, 1);
  assert.equal(r.e.stats.combo, 0);
  r.e.lane("Digit2", r.clock);                        // G
  assert.equal(r.e.chart.targets[1].result, "perfect");
});

test("piano mode: any inversion of the chord counts", () => {
  const r = rig(songChart(FOUR), { wait: false, metronome: false, mode: "piano" });
  r.start();
  r.to(0);
  for (const n of [64, 67, 72]) r.input.held.add(n); // E G C
  r.e.notesChanged(r.clock);
  assert.equal(r.e.chart.targets[0].result, "perfect");
});

test("MIDI: notes to play follow the octave and a MIDI keyboard being plugged in", () => {
  const midi = { notes: [{ note: 60, start: 1, dur: 0.5, vel: 90, track: 0, ch: 0 }, { note: 84, start: 1, dur: 0.5, vel: 90, track: 0, ch: 0 }], duration: 2 };
  const r = rig(chartFromMidi(midi, new Set([0]), "m"));
  const t = r.e.chart.targets[0];
  assert.deepEqual(r.e.required(t), [60]);            // keys reach 60..77
  r.input.base = 72;
  assert.deepEqual(r.e.required(t), [84]);            // keys reach 72..89
  r.input.midiDevice = true;
  assert.deepEqual(r.e.required(t), [60, 84]);
});

const SECTIONS = "bpm: 60\nbeats: 4\n[A]\nC G\n[B]\nAm F";

test("section ranges", () => {
  const rs = sectionRanges(songChart(SECTIONS));
  assert.deepEqual(rs.map((x) => [x.name, x.start, x.end, x.bar]), [["A", 0, 8, 1], ["B", 8, 16, 3]]);
});

test("loop: repeats a section, speeds up after a clean pass, not after a messy one", () => {
  const chart = songChart(SECTIONS);
  const r = rig(chart, { wait: false, metronome: false, autoSpeed: true, speed: 0.5, maxSpeed: 1 });
  const B = sectionRanges(chart)[1];
  r.e.setLoop(B);
  assert.deepEqual(chart.targets.map((t) => t.result), ["skip", "skip", null, null], "blocks outside the loop are skipped");
  assert.equal(r.e.pos, 8 - 4, "starts one count-in bar before the section");
  const passes = [];
  r.e.onPass = (p) => passes.push(p);
  r.start();
  r.to(8); r.e.tap("Space", r.clock);
  r.to(12); r.e.tap("Space", r.clock);
  r.nextPass();                                       // end of section -> pass 1
  assert.equal(passes.length, 1);
  assert.equal(passes[0].clean, true);
  assert.equal(r.e.speed, 0.55);
  assert.ok(r.e.pos < 8, "jumped back to the count-in");
  assert.deepEqual(chart.targets.map((t) => t.result), ["skip", "skip", null, null], "loop blocks are reset");
  r.to(8); r.e.tap("Space", r.clock);
  r.nextPass();                                       // second chord missed -> pass 2 not clean
  assert.equal(passes.length, 2);
  assert.equal(passes[1].clean, false);
  assert.equal(r.e.speed, 0.55);
  assert.equal(r.e.finished, false, "a loop never finishes on its own");
});

test("loop: speed-up stops at the ceiling", () => {
  const chart = songChart(SECTIONS);
  const r = rig(chart, { wait: true, metronome: false, autoSpeed: true, speed: 0.95, maxSpeed: 1 });
  r.e.setLoop(sectionRanges(chart)[0]);
  r.start();
  for (let pass = 0; pass < 3; pass++) {
    r.to(0); r.e.tap("Space", r.clock);               // wait mode: instant answer = perfect
    r.to(4); r.e.tap("Space", r.clock);
    r.nextPass();
  }
  assert.equal(r.e.passes, 3);
  assert.equal(r.e.speed, 1);
});
