// Falling-notes game engine shared by chord songs and MIDI files.
import { drawPiano, pianoGeometry, laneLabel, LANE_CODES, MAPPED_SPAN } from "./keys.js";
import { palette } from "./theory.js";

const COL = {
  bg: "#16171d", lane: "#1e2029", line: "#2a2d39", text: "#e8e9ef", dim: "#8d91a3",
  block: "#5b9cff", blockAlt: "#8b7bff", auto: "#4a4e60", hit: "#4fd18b", miss: "#ef5f5f", hint: "#ffaa3c",
};
const GRADE_TEXT = { perfect: "Perfect", good: "Good", ok: "OK", miss: "Miss", wrong: "Wrong chord" };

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

export class Game {
  constructor(canvas, piano, input) {
    this.canvas = canvas;
    this.g = canvas.getContext("2d");
    this.piano = piano;
    this.input = input;        // {base, held:Set<note>, midiDevice:bool}
    this.chart = null;
    this.mode = "easy";        // easy | lanes | piano
    this.wait = true;
    this.demo = false;
    this.metronome = true;
    this.speed = 1;
    this.onFinish = null;
    this.reset();
  }

  load(chart, mode) {
    this.chart = chart;
    if (mode) this.mode = mode;
    this.reset();
  }

  reset() {
    this.running = false;
    this.started = false;
    this.waiting = false;
    this.finished = false;
    const countIn = this.chart?.kind === "song" ? this.chart.beats * this.chart.spb : 2;
    this.pos = -countIn;
    this.lastNow = performance.now();
    this.nextBeat = Math.round(this.pos / (this.chart?.spb || 0.5));
    this.nextAuto = 0;
    this.nextDemo = 0;
    this.stats = { perfect: 0, good: 0, ok: 0, miss: 0, wrong: 0, combo: 0, best: 0 };
    this.feedback = null;
    this.tapNotes = new Map();
    if (this.chart) for (const t of this.chart.targets) { t.result = null; t.req = null; }
  }

  toggle() {
    if (!this.chart) return;
    if (this.finished) this.reset();
    this.running = !this.running;
    this.started = true;
    this.lastNow = performance.now();
    this.piano.resume();
  }

  // ---------------------------------------------------------------- clock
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
    if (t.req) return t.req;
    if (t.chord) return [];
    const lo = this.input.base, hi = this.input.base + MAPPED_SPAN;
    t.req = this.input.midiDevice ? t.notes : t.notes.filter((n) => n >= lo && n <= hi);
    return t.req;
  }

  update(now) {
    const dt = ((now - this.lastNow) / 1000) * this.speed;
    this.lastNow = now;
    if (!this.running || !this.chart) return;
    if (!this.waiting) {
      let np = this.pos + dt;
      if (this.wait) {
        const t = this.chart.targets.find((x) => !x.result && this.needsPlayer(x) && x.time <= np);
        if (t) { np = Math.max(this.pos, t.time); this.waiting = t; this.waitSince = now; }
      }
      this.pos = np;
    }
    this.schedule();
    if (!this.wait) {
      for (const t of this.chart.targets) {
        if (t.result || t.time + this.lateWindow(t) > this.pos) continue;
        if (this.needsPlayer(t)) this.grade(t, "miss");
        else t.result = "auto";
      }
    } else if (!this.waiting) {
      for (const t of this.chart.targets) if (!t.result && !this.needsPlayer(t) && t.time < this.pos) t.result = "auto";
    }
    if (this.pos > this.chart.end + 1) {
      this.running = false;
      this.finished = true;
      this.onFinish?.(this.summary());
    }
  }

  /** Book metronome clicks, demo chords and accompaniment slightly ahead on the audio clock (no frame jitter). */
  schedule() {
    if (this.waiting) return;
    const ahead = 0.12;
    const ctxNow = this.piano.ctx.currentTime;
    const at = (songTime) => ctxNow + Math.max(0, (songTime - this.pos) / this.speed);
    const c = this.chart;
    if (this.metronome && c.kind === "song") {
      while (this.nextBeat * c.spb < this.pos + ahead) {
        const bt = this.nextBeat * c.spb;
        if (bt >= this.pos - 0.05 && bt <= c.end) this.piano.click(((this.nextBeat % c.beats) + c.beats) % c.beats === 0, at(bt));
        this.nextBeat++;
      }
    } else {
      this.nextBeat = Math.ceil((this.pos + ahead) / c.spb);
    }
    const ts = c.targets;
    while (this.nextDemo < ts.length && ts[this.nextDemo].time < this.pos + ahead) {
      const t = ts[this.nextDemo++];
      if (t.time < this.pos - 0.1) continue;
      const dur = t.dur / this.speed;
      if (t.chord) {
        if (this.demo) t.chord.voicing(this.input.base).forEach((n) => this.piano.playScheduled(n, 85, at(t.time), dur));
      } else {
        const req = this.demo ? [] : this.required(t);
        t.notes.filter((n) => !req.includes(n)).forEach((n) => this.piano.playScheduled(n, t.vel || 90, at(t.time), dur));
      }
    }
    const auto = c.auto || [];
    while (this.nextAuto < auto.length && auto[this.nextAuto].start < this.pos + ahead) {
      const n = auto[this.nextAuto++];
      if (n.start >= this.pos - 0.1) this.piano.playScheduled(n.note, Math.round(n.vel * 0.8), at(n.start), n.dur / this.speed);
    }
  }

  lateWindow(t) {
    return this.mode === "piano" ? Math.max(0.35, Math.min(t.dur * 0.6, 1.0)) : 0.3;
  }

  candidates(p) {
    return this.chart.targets.filter((t) => !t.result && this.needsPlayer(t) && t.time - 0.3 <= p && p <= t.time + this.lateWindow(t));
  }

  grade(t, kind) {
    t.result = kind;
    this.stats[kind]++;
    if (kind === "miss") this.stats.combo = 0;
    else { this.stats.combo++; this.stats.best = Math.max(this.stats.best, this.stats.combo); }
    this.feedback = { text: GRADE_TEXT[kind], kind, at: performance.now() };
    if (this.waiting === t) { this.waiting = false; this.lastNow = performance.now(); }
  }

  judge(t, p) {
    if (this.waiting === t) {
      // The song paused for you: grade by how quickly you got it once it stopped.
      const waited = (performance.now() - this.waitSince) / 1000;
      return this.grade(t, waited < 0.15 ? "perfect" : waited < 0.8 ? "good" : "ok");
    }
    const d = Math.abs(p - t.time);
    this.grade(t, d <= 0.1 ? "perfect" : "good");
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
    if (cand) this.judge(cand, p);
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
    if (match) this.judge(match, p);
    else if (cands.length && this.running) {
      this.stats.wrong++; this.stats.combo = 0;
      this.feedback = { text: GRADE_TEXT.wrong, kind: "miss", at: performance.now() };
    }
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
      if (ok) { this.judge(t, p); break; }
    }
  }

  activeTarget(p) {
    const ts = this.chart.targets;
    for (let i = ts.length - 1; i >= 0; i--) if (ts[i].time <= p + 0.3) return ts[i];
    return ts[0];
  }

  summary() {
    const s = this.stats;
    const judged = s.perfect + s.good + s.ok + s.miss;
    const acc = judged ? Math.round((100 * (s.perfect + 0.8 * s.good + 0.6 * s.ok)) / (judged + s.wrong * 0.5)) : 0;
    return { ...s, judged, accuracy: Math.min(100, acc) };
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

  // ---------------------------------------------------------------- drawing
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const r = this.canvas.getBoundingClientRect();
    if (this.canvas.width !== Math.round(r.width * dpr) || this.canvas.height !== Math.round(r.height * dpr)) {
      this.canvas.width = Math.round(r.width * dpr);
      this.canvas.height = Math.round(r.height * dpr);
    }
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return r;
  }

  draw() {
    const { width: W, height: H } = this.resize();
    const g = this.g;
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, W, H);
    if (!this.chart) {
      this.centerText("Pick a song", W / 2, H / 2, 28, COL.dim);
      return;
    }
    if (this.mode === "piano") this.drawPianoMode(W, H);
    else this.drawLanes(W, H);
    this.drawHud(W, H);
  }

  centerText(s, x, y, size, color, weight = 700) {
    const g = this.g;
    g.fillStyle = color; g.font = `${weight} ${size}px system-ui`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(s, x, y);
    g.textBaseline = "alphabetic";
  }

  drawLanes(W, H) {
    const g = this.g;
    const easy = this.mode === "easy";
    const lanes = easy ? [null] : this.chart.palette;
    const hitY = H - 90;
    const pps = (hitY - 40) / 3.2; // pixels per second of song time
    const laneW = easy ? Math.min(320, W * 0.4) : Math.min(120, (W - 40) / lanes.length);
    const x0 = (W - laneW * lanes.length) / 2;
    const laneOf = (t) => (easy ? 0 : lanes.findIndex((c) => c.name() === t.chord.name()));

    lanes.forEach((c, i) => {
      g.fillStyle = i % 2 ? COL.lane : "#1b1d25";
      g.fillRect(x0 + i * laneW, 0, laneW, hitY);
    });
    this.drawBeatLines(x0, laneW * lanes.length, hitY, pps);

    for (const t of this.chart.targets) {
      const y1 = hitY - (t.time - this.pos) * pps;
      const y0 = y1 - t.dur * pps;
      if (y1 < -10 || y0 > hitY + 60) continue;
      const i = laneOf(t);
      const x = x0 + i * laneW + 6, w = laneW - 12;
      const color = t.result === "miss" ? COL.miss : t.result && t.result !== "auto" ? COL.hit : this.demo ? COL.auto : COL.block;
      g.globalAlpha = t.result ? 0.55 : 1;
      g.fillStyle = color;
      g.beginPath(); g.roundRect(x, y0 + 2, w, Math.max(8, y1 - y0 - 4), 8); g.fill();
      g.globalAlpha = 1;
      g.fillStyle = "#0e0f14";
      g.font = "700 20px system-ui"; g.textAlign = "center";
      if (y1 - y0 > 24) g.fillText(t.label, x + w / 2, y1 - 12);
    }
    // hit line + labels
    g.fillStyle = "#e8e9ef"; g.fillRect(x0, hitY - 2, laneW * lanes.length, 3);
    lanes.forEach((c, i) => {
      const cx = x0 + i * laneW + laneW / 2;
      const code = easy ? null : LANE_CODES[i];
      const pressed = easy ? this.tapNotes.size > 0 : this.tapNotes.has(code);
      g.fillStyle = pressed ? COL.block : "#262935";
      g.beginPath(); g.roundRect(x0 + i * laneW + 4, hitY + 10, laneW - 8, 62, 8); g.fill();
      this.centerText(easy ? "Space / F / J" : laneLabel(code), cx, hitY + 28, easy ? 16 : 18, pressed ? "#0e0f14" : COL.dim);
      if (!easy) this.centerText(c.name(), cx, hitY + 54, 17, pressed ? "#0e0f14" : COL.text);
      else this.centerText("tap on the line", cx, hitY + 54, 14, COL.dim, 500);
    });
    if (easy) this.drawNowNext(W, hitY);
  }

  drawNowNext(W, hitY) {
    const p = this.pos;
    const ts = this.chart.targets;
    let i = ts.findIndex((t) => t.time + t.dur > p);
    if (i < 0) return;
    const now = ts[i].time <= p + 0.05 ? ts[i] : null;
    const next = now ? ts[i + 1] : ts[i];
    const left = W * 0.13;
    if (now) { this.centerText("now", left, hitY - 170, 14, COL.dim, 500); this.centerText(now.label, left, hitY - 120, 64, COL.text); }
    if (next) {
      this.centerText("next", W - left, hitY - 170, 14, COL.dim, 500);
      this.centerText(next.label, W - left, hitY - 120, 44, COL.dim);
      const secs = (next.time - p) / this.speed;
      if (secs >= 0 && secs < 10) this.centerText(`in ${secs.toFixed(1)}s`, W - left, hitY - 80, 14, COL.dim, 500);
    }
  }

  drawBeatLines(x, w, hitY, pps) {
    const c = this.chart;
    if (c.kind !== "song") return;
    const g = this.g;
    const first = Math.ceil((this.pos - 0.5) / c.spb);
    for (let b = first; ; b++) {
      const y = hitY - (b * c.spb - this.pos) * pps;
      if (y < 0) break;
      const bar = ((b % c.beats) + c.beats) % c.beats === 0;
      g.fillStyle = bar ? COL.line : "#20222b";
      g.fillRect(x, y, w, bar ? 2 : 1);
    }
    for (const s of c.sections) {
      const y = hitY - (s.time - this.pos) * pps;
      if (y < 20 || y > hitY) continue;
      g.fillStyle = COL.hint; g.font = "600 13px system-ui"; g.textAlign = "left";
      g.fillText(s.name, x + 6, y - 6);
    }
  }

  pianoRange() {
    const b = this.input.base;
    if (this.chart.kind === "midi") {
      const [mn, mx] = this.chart.range;
      let lo = Math.min(mn, b), hi = Math.max(mx, b + MAPPED_SPAN);
      if (hi - lo < 24) hi = lo + 24;
      return [Math.max(21, lo - 1), Math.min(108, hi + 1)];
    }
    return [b - 12, b + 23];
  }

  drawPianoMode(W, H) {
    const g = this.g;
    const pianoH = Math.min(150, H * 0.3);
    const hitY = H - pianoH;
    const pps = (hitY - 30) / 3;
    const [lo, hi] = this.pianoRange();
    const geo = pianoGeometry(lo, hi, 10, hitY, W - 20, pianoH - 6);
    g.fillStyle = "#1b1d25"; g.fillRect(10, 0, W - 20, hitY);
    this.drawBeatLines(10, W - 20, hitY, pps);

    for (const t of this.chart.targets) {
      const y1 = hitY - (t.time - this.pos) * pps;
      const y0 = y1 - t.dur * pps;
      if (y1 < -10 || y0 > hitY) continue;
      const shape = this.shapeOf(t);
      const req = t.chord ? shape : this.required(t);
      for (const n of shape) {
        const k = geo.keys.get(n);
        if (!k) continue;
        const needed = !this.demo && req.includes(n);
        g.fillStyle = t.result === "miss" ? COL.miss : t.result && t.result !== "auto" ? COL.hit
          : needed ? (k.black ? COL.blockAlt : COL.block) : COL.auto;
        g.globalAlpha = t.result ? 0.5 : 1;
        const w = k.black ? k.w : k.w - 6;
        g.beginPath(); g.roundRect(k.x + (k.w - w) / 2, y0 + 1, w, Math.max(6, y1 - y0 - 2), 5); g.fill();
        g.globalAlpha = 1;
      }
      if (t.chord && y1 - y0 > 18) {
        const xs = shape.map((n) => geo.keys.get(n)).filter(Boolean);
        if (xs.length) {
          g.fillStyle = COL.text; g.font = "700 15px system-ui"; g.textAlign = "left";
          g.fillText(t.label, xs[xs.length - 1].x + xs[xs.length - 1].w + 6, y1 - 6);
        }
      }
    }
    g.fillStyle = "#e8e9ef"; g.fillRect(10, hitY - 2, W - 20, 2);
    drawPiano(g, geo, {
      held: this.input.held, hints: this.hintNotes(), base: this.input.base,
      sounding: (n) => this.piano.isSounding(n),
    });
  }

  drawHud(W) {
    const g = this.g, s = this.summary();
    g.textAlign = "left";
    g.fillStyle = COL.text; g.font = "700 18px system-ui";
    g.fillText(this.chart.title, 20, 30);
    const sec = [...this.chart.sections].reverse().find((x) => x.time <= this.pos + 0.01);
    g.fillStyle = COL.dim; g.font = "500 13px system-ui";
    g.fillText([this.chart.subtitle, sec?.name].filter(Boolean).join("  ·  "), 20, 50);

    g.textAlign = "right";
    g.fillStyle = COL.text; g.font = "700 18px system-ui";
    g.fillText(this.demo ? "Demo" : `${s.accuracy}%   combo ${s.combo}`, W - 20, 30);
    g.fillStyle = COL.dim; g.font = "500 13px system-ui";
    if (!this.demo) g.fillText(`perfect ${s.perfect}  good ${s.good + s.ok}  miss ${s.miss}${s.wrong ? `  wrong ${s.wrong}` : ""}`, W - 20, 50);

    const cy = 140;
    if (!this.running && !this.finished) this.centerText(this.started ? "Paused — Enter to continue" : "Press Enter to start", W / 2, cy, 26, COL.text);
    else if (this.running && this.pos < 0 && this.chart.kind === "song") {
      const beatsLeft = Math.ceil(-this.pos / this.chart.spb);
      this.centerText(String(beatsLeft), W / 2, cy, 54, COL.dim);
    }
    if (this.waiting && this.running) {
      const what = this.waiting.chord ? this.waiting.label : "the orange keys";
      this.centerText(`Waiting for you: play ${what}`, W / 2, cy, 22, COL.hint);
    }
    if (this.feedback && performance.now() - this.feedback.at < 600) {
      const a = 1 - (performance.now() - this.feedback.at) / 600;
      g.globalAlpha = a;
      this.centerText(this.feedback.text, W / 2, cy + 50, 26, this.feedback.kind === "miss" ? COL.miss : COL.hit);
      g.globalAlpha = 1;
    }
  }
}
