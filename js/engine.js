// Game engine without drawing: song clock, wait mode, audio scheduling, judging, scoring and section loops.
// No DOM or canvas here, and the clock is injectable, so all of it runs (and is tested) in Node.
import { LANE_CODES, MAPPED_SPAN } from "./keys.js";
import { palette } from "./theory.js";

export const GRADE_TEXT = { perfect: "Perfect", good: "Good", ok: "OK", miss: "Miss", wrong: "Wrong chord" };

// Timing error allowed per grade, in real seconds (so slowing a song down doesn't loosen the grade).
// Building a chord on a piano takes longer than one tap, so that mode is more forgiving.
export const WINDOWS = {
  tap: { perfect: 0.06, good: 0.14 },
  piano: { perfect: 0.12, good: 0.25 },
};
const EARLY = 0.3;        // how early (song seconds) a press can count for a block
const LOOKAHEAD = 0.12;   // how far ahead (real seconds) sounds are booked on the audio clock
const MAX_SPEED = 1.25;   // fastest selectable speed; used to size the pre-roll

/** Turn a parsed chord song into a chart. */
export function chartFromSong(song) {
  const spb = 60 / song.bpm;
  return {
    kind: "song",
    title: song.title, subtitle: song.artist, beats: song.beats, spb,
    targets: song.events.filter((e) => e.chord).map((e) => ({
      time: e.t * spb, dur: e.beats * spb, chord: e.chord, label: e.chord.name(), section: e.section,
    })),
    sections: song.sections.map((s) => ({ name: s.name, time: s.t * spb })),
    palette: palette(song),
    end: song.totalBeats * spb,
  };
}

/** Turn parsed MIDI into a chart: chosen tracks become targets, the rest is accompaniment. */
export function chartFromMidi(midi, practiceTracks, name) {
  const notes = midi.notes.filter((n) => n.ch !== 9);
  const practice = notes.filter((n) => practiceTracks.has(n.track));
  const targets = [];
  for (const n of practice) {
    const last = targets[targets.length - 1];
    if (last && n.start - last.time < 0.04) {
      last.notes.push(n.note); last.dur = Math.max(last.dur, n.dur);
    } else targets.push({ time: n.start, dur: n.dur, notes: [n.note], vel: n.vel, label: "" });
  }
  const all = notes.map((n) => n.note);
  return {
    kind: "midi", title: name, subtitle: `${targets.length} steps`, beats: 4, spb: 0.5,
    targets, sections: [],
    auto: notes.filter((n) => !practiceTracks.has(n.track)),
    range: all.length ? [Math.min(...all), Math.max(...all)] : [60, 72],
    end: midi.duration,
  };
}

/** Loopable ranges of a song chart: one per section heading, ending where the next section starts. */
export function sectionRanges(chart) {
  const out = [];
  const secs = chart.sections;
  const barLen = chart.beats * chart.spb;
  secs.forEach((s, i) => {
    const end = i + 1 < secs.length ? secs[i + 1].time : chart.end;
    if (end - s.time > 1e-6) out.push({ name: s.name, start: s.time, end, bar: Math.round(s.time / barLen) + 1 });
  });
  return out;
}

const emptyStats = () => ({ perfect: 0, good: 0, ok: 0, miss: 0, wrong: 0, combo: 0, best: 0 });

export function accuracyOf(s) {
  const judged = s.perfect + s.good + s.ok + s.miss;
  const acc = judged ? Math.round((100 * (s.perfect + 0.8 * s.good + 0.6 * s.ok)) / (judged + s.wrong * 0.5)) : 0;
  return { judged, accuracy: Math.min(100, acc) };
}

export class Engine {
  /**
   * piano: {ctx:{currentTime}, click, playScheduled, chord, chordOff, resume}
   * input: {base, held:Set<note>, midiDevice:bool}
   */
  constructor(piano, input, { now = () => performance.now() } = {}) {
    this.piano = piano;
    this.input = input;
    this.now = now;
    this.chart = null;
    this.mode = "easy";        // easy | lanes | piano
    this.wait = true;
    this.demo = false;
    this.metronome = true;
    this.speed = 1;
    this.lagMs = 0;            // calibrated lag: sounds start this much early so you hear them on the beat
    this.loop = null;          // {name, start, end} in song seconds, or null for the whole song
    this.autoSpeed = false;    // in a loop: +speedStep after every clean pass, up to maxSpeed
    this.speedStep = 0.05;
    this.maxSpeed = 1;
    this.onFinish = null;
    this.onPass = null;
    this.onSpeedChange = null;
    this.reset();
  }

  load(chart, mode) {
    this.chart = chart;
    if (mode) this.mode = mode;
    this.loop = null;
    this.reset();
  }

  setLoop(loop) {
    this.loop = loop;
    this.reset();
  }

  get countIn() { return this.chart?.kind === "song" ? this.chart.beats * this.chart.spb : 2; }
  get loopStart() { return this.loop?.start ?? 0; }

  reset() {
    this.running = false;
    this.started = false;
    this.waiting = false;
    this.finished = false;
    // Pre-roll leaves room to start the first count-in click early by the lag.
    const preroll = (Math.max(0, this.lagMs) / 1000) * MAX_SPEED;
    this.pos = this.loopStart - this.countIn - preroll;
    this.lastNow = this.now();
    this.rewindCursors();
    this.stats = emptyStats();
    this.pass = emptyStats();
    this.passes = 0;
    this.lastPass = null;
    this.feedback = null;
    this.tapNotes = new Map();
    if (this.chart) for (const t of this.chart.targets) { t.result = this.inLoop(t) ? null : "skip"; t.req = null; t.reqKey = null; }
  }

  rewindCursors() {
    this.nextBeat = Math.floor(this.pos / (this.chart?.spb || 0.5));
    this.nextDemo = 0;
    this.nextAuto = 0;
  }

  inLoop(t) { return !this.loop || (t.time >= this.loop.start - 1e-6 && t.time < this.loop.end - 1e-6); }

  toggle() {
    if (!this.chart) return;
    if (this.finished) this.reset();
    this.running = !this.running;
    this.started = true;
    this.lastNow = this.now();
    this.piano.resume();
  }

  // ---------------------------------------------------------------- clock
  /** Song position at an input event's timestamp (same time base as performance.now()). */
  posAt(ts) {
    if (!this.running || this.waiting) return this.pos;
    return this.pos + ((ts - this.lastNow) / 1000) * this.speed;
  }

  needsPlayer(t) {
    if (this.demo) return false;
    if (t.chord) return true;
    return this.required(t).length > 0;
  }

  /** Notes of a MIDI step the player must press: those on reachable keys (all of them with a MIDI keyboard). */
  required(t) {
    if (t.chord) return [];
    const key = `${this.input.base}|${this.input.midiDevice}`;
    if (t.reqKey === key) return t.req;
    const lo = this.input.base, hi = this.input.base + MAPPED_SPAN;
    t.req = this.input.midiDevice ? t.notes : t.notes.filter((n) => n >= lo && n <= hi);
    t.reqKey = key;
    return t.req;
  }

  /** First block still waiting for the player (wait mode pauses on it). */
  blocker() { return this.chart.targets.find((x) => !x.result && this.needsPlayer(x)); }

  update(now) {
    const dt = ((now - this.lastNow) / 1000) * this.speed;
    this.lastNow = now;
    if (!this.running || !this.chart) return;
    if (!this.waiting) {
      let np = this.pos + dt;
      if (this.wait) {
        const t = this.blocker();
        if (t && t.time <= np) { np = Math.max(this.pos, t.time); this.waiting = t; this.waitSince = now; }
      }
      this.pos = np;
    }
    if (!this.wait) {
      for (const t of this.chart.targets) {
        if (t.result || t.time + this.lateWindow(t) > this.pos) continue;
        if (this.needsPlayer(t)) this.grade(t, "miss", now);
        else t.result = "auto";
      }
    } else if (!this.waiting) {
      for (const t of this.chart.targets) if (!t.result && !this.needsPlayer(t) && t.time < this.pos) t.result = "auto";
    }
    if (this.loop) {
      if (this.pos >= this.loop.end) this.finishPass(now);
    } else if (this.pos > this.chart.end + 1) {
      this.running = false;
      this.finished = true;
      this.onFinish?.(this.summary());
    }
    this.schedule();
  }

  /** End of one loop pass: score it, maybe speed up, and jump back to the count-in before the section. */
  finishPass(now) {
    for (const t of this.chart.targets) {
      if (t.result || !this.inLoop(t)) continue;
      if (this.needsPlayer(t)) this.grade(t, "miss", now);
      else t.result = "auto";
    }
    const p = this.pass;
    const { judged, accuracy } = accuracyOf(p);
    const clean = !this.demo && judged > 0 && p.miss + p.ok + p.wrong === 0;
    let sped = false;
    if (clean && this.autoSpeed && this.speed < this.maxSpeed - 1e-9) {
      this.speed = Math.min(this.maxSpeed, Math.round((this.speed + this.speedStep) * 100) / 100);
      sped = true;
      this.onSpeedChange?.(this.speed);
    }
    this.passes++;
    this.lastPass = { n: this.passes, clean, accuracy, speed: this.speed, sped };
    this.pass = emptyStats();
    for (const t of this.chart.targets) if (this.inLoop(t)) { t.result = null; }
    this.pos = this.loop.start - this.countIn + (this.pos - this.loop.end);
    this.rewindCursors();
    this.onPass?.(this.lastPass);
  }

  /**
   * Book metronome clicks, demo chords and accompaniment slightly ahead on the audio clock (no frame jitter).
   * Every sound starts `lagMs` early, so it reaches the player's ears as its block reaches the line.
   */
  schedule() {
    if (!this.running || this.waiting) return;
    const c = this.chart;
    const lead = this.lagMs / 1000;
    const ctxNow = this.piano.ctx.currentTime;
    const at = (songTime) => ctxNow + Math.max(0, (songTime - this.pos) / this.speed - lead);
    let horizon = this.pos + (LOOKAHEAD + Math.max(0, lead)) * this.speed;
    if (this.loop) horizon = Math.min(horizon, this.loop.end - 1e-6);
    // In wait mode nothing past the next block is booked: the song may stop there.
    if (this.wait) { const b = this.blocker(); if (b) horizon = Math.min(horizon, b.time + 1e-6); }

    if (this.metronome && c.kind === "song") {
      while (this.nextBeat * c.spb < horizon) {
        const bt = this.nextBeat * c.spb;
        if (bt >= this.pos - 0.05 && bt <= c.end) this.piano.click(((this.nextBeat % c.beats) + c.beats) % c.beats === 0, at(bt));
        this.nextBeat++;
      }
    } else {
      this.nextBeat = Math.ceil(horizon / c.spb);
    }
    const ts = c.targets;
    while (this.nextDemo < ts.length && ts[this.nextDemo].time < horizon) {
      const t = ts[this.nextDemo++];
      if (t.time < this.pos - 0.1 || t.result === "skip") continue;
      const dur = t.dur / this.speed;
      if (t.chord) {
        if (this.demo) t.chord.voicing(this.input.base).forEach((n) => this.piano.playScheduled(n, 85, at(t.time), dur));
      } else {
        const req = this.demo ? [] : this.required(t);
        t.notes.filter((n) => !req.includes(n)).forEach((n) => this.piano.playScheduled(n, t.vel || 90, at(t.time), dur));
      }
    }
    const auto = c.auto || [];
    while (this.nextAuto < auto.length && auto[this.nextAuto].start < horizon) {
      const n = auto[this.nextAuto++];
      if (n.start < this.pos - 0.1 || (this.loop && n.start < this.loop.start)) continue;
      this.piano.playScheduled(n.note, Math.round(n.vel * 0.8), at(n.start), n.dur / this.speed);
    }
  }

  lateWindow(t) {
    return this.mode === "piano" ? Math.max(0.35, Math.min(t.dur * 0.6, 1.0)) : 0.3;
  }

  candidates(p) {
    if (this.waiting) return [this.waiting];
    return this.chart.targets.filter((t) => !t.result && this.needsPlayer(t) && t.time - EARLY <= p && p <= t.time + this.lateWindow(t));
  }

  grade(t, kind, ts = this.now()) {
    t.result = kind;
    for (const s of [this.stats, this.pass]) {
      s[kind]++;
      if (kind === "miss") s.combo = 0;
      else { s.combo++; s.best = Math.max(s.best, s.combo); }
    }
    this.feedback = { text: GRADE_TEXT[kind], kind, at: ts };
    if (this.waiting === t) { this.waiting = false; this.lastNow = this.now(); }
  }

  judge(t, p, ts) {
    if (this.waiting === t) {
      // The song paused for you: grade by how quickly you got it once it stopped.
      const waited = (ts - this.waitSince) / 1000;
      return this.grade(t, waited < 0.15 ? "perfect" : waited < 0.8 ? "good" : "ok", ts);
    }
    const err = Math.abs(p - t.time) / this.speed;
    const w = this.mode === "piano" ? WINDOWS.piano : WINDOWS.tap;
    this.grade(t, err <= w.perfect ? "perfect" : err <= w.good ? "good" : "ok", ts);
  }

  wrong(ts) {
    for (const s of [this.stats, this.pass]) { s.wrong++; s.combo = 0; }
    this.feedback = { text: GRADE_TEXT.wrong, kind: "miss", at: ts };
  }

  // ---------------------------------------------------------------- input
  /** Easy mode: any tap plays whatever chord is due now. */
  tap(code, ts) {
    if (!this.chart || this.chart.kind !== "song") return;
    const p = this.posAt(ts);
    const cand = this.candidates(p)[0];
    const target = cand || this.activeTarget(p);
    if (!target) return;
    const notes = target.chord.voicing(this.input.base);
    this.piano.chord(notes, 92);
    this.tapNotes.set(code, notes);
    if (cand) this.judge(cand, p, ts);
  }

  /** Lanes mode: each key is one of the song's chords. */
  lane(code, ts) {
    const idx = LANE_CODES.indexOf(code);
    const chord = this.chart?.palette?.[idx];
    if (!chord) return;
    const p = this.posAt(ts);
    const notes = chord.voicing(this.input.base);
    this.piano.chord(notes, 92);
    this.tapNotes.set(code, notes);
    const cands = this.candidates(p);
    const match = cands.find((t) => t.chord.name() === chord.name());
    if (match) this.judge(match, p, ts);
    else if (cands.length && this.running) this.wrong(ts);
  }

  release(code) {
    const notes = this.tapNotes.get(code);
    if (notes) { this.tapNotes.delete(code); this.piano.chordOff(notes); }
  }

  /** Piano mode: called whenever the set of held notes changes. */
  notesChanged(ts) {
    if (!this.chart || this.mode !== "piano") return;
    const p = this.posAt(ts);
    const held = this.input.held;
    const pcs = new Set([...held].map((n) => n % 12));
    for (const t of this.candidates(p)) {
      const ok = t.chord ? t.chord.matches(pcs) : this.required(t).every((n) => held.has(n));
      if (ok) { this.judge(t, p, ts); break; }
    }
  }

  activeTarget(p) {
    const ts = this.chart.targets.filter((t) => t.result !== "skip");
    for (let i = ts.length - 1; i >= 0; i--) if (ts[i].time <= p + EARLY) return ts[i];
    return ts[0];
  }

  summary() {
    return { ...this.stats, ...accuracyOf(this.stats) };
  }

  /** Notes currently suggested on the keyboard (orange). */
  hintNotes() {
    if (!this.chart || this.mode !== "piano") return new Set();
    const p = this.pos;
    const t = this.waiting || this.chart.targets.find((x) => !x.result && x.time + this.lateWindow(x) >= p);
    if (!t || t.time - p > 1.2) return new Set();
    return new Set(this.shapeOf(t));
  }

  shapeOf(t) {
    if (t.chord) return t.chord.playable(this.input.base, this.input.base + MAPPED_SPAN);
    return t.notes;
  }
}
