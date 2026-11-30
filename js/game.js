// Drawing for the falling-notes game. All timing, scoring and scheduling lives in engine.js.
import { drawPiano, pianoGeometry, laneLabel, LANE_CODES, MAPPED_SPAN } from "./keys.js";
import { Engine } from "./engine.js";

export { chartFromSong, chartFromMidi, sectionRanges } from "./engine.js";

const COL = {
  bg: "#16171d", lane: "#1e2029", line: "#2a2d39", text: "#e8e9ef", dim: "#8d91a3",
  block: "#5b9cff", blockAlt: "#8b7bff", auto: "#4a4e60", hit: "#4fd18b", miss: "#ef5f5f", hint: "#ffaa3c",
};

export class Game extends Engine {
  constructor(canvas, piano, input) {
    super(piano, input);
    this.canvas = canvas;
    this.g = canvas.getContext("2d");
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

  /** Block colour: red missed, green hit, grey for auto-played or outside the loop, blue to play. */
  blockColor(t, needed, black) {
    if (t.result === "miss") return COL.miss;
    if (t.result === "skip" || t.result === "auto" || !needed) return COL.auto;
    if (t.result) return COL.hit;
    return black ? COL.blockAlt : COL.block;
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
      g.globalAlpha = t.result === "skip" ? 0.3 : t.result ? 0.55 : 1;
      g.fillStyle = this.blockColor(t, !this.demo, false);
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
    const ts = this.chart.targets.filter((t) => t.result !== "skip");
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
        g.fillStyle = this.blockColor(t, needed, k.black);
        g.globalAlpha = t.result === "skip" ? 0.3 : t.result ? 0.5 : 1;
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
    if (!this.demo) g.fillText(`perfect ${s.perfect}  good ${s.good}  ok ${s.ok}  miss ${s.miss}${s.wrong ? `  wrong ${s.wrong}` : ""}`, W - 20, 50);

    if (this.loop) {
      const lp = this.lastPass;
      const last = lp ? `  ·  last pass ${lp.clean ? "clean" : `${lp.accuracy}%`}${lp.sped ? " → faster" : ""}` : "";
      g.textAlign = "left"; g.fillStyle = COL.hint; g.font = "600 13px system-ui";
      g.fillText(`Loop: ${this.loop.name}  ·  pass ${this.passes + 1}  ·  speed ${Math.round(this.speed * 100)}%${last}`, 20, 72);
    }

    const cy = 140;
    if (!this.running && !this.finished) this.centerText(this.started ? "Paused — Enter to continue" : "Press Enter to start", W / 2, cy, 26, COL.text);
    else if (this.running && this.pos < this.loopStart && this.chart.kind === "song") {
      const beatsLeft = Math.min(this.chart.beats, Math.ceil((this.loopStart - this.pos) / this.chart.spb));
      this.centerText(String(beatsLeft), W / 2, cy, 54, COL.dim);
    }
    if (this.waiting && this.running) {
      const what = this.waiting.chord ? this.waiting.label : "the orange keys";
      this.centerText(`Waiting for you: play ${what}`, W / 2, cy, 22, COL.hint);
    }
    if (this.feedback && this.now() - this.feedback.at < 600) {
      const a = 1 - (this.now() - this.feedback.at) / 600;
      g.globalAlpha = a;
      this.centerText(this.feedback.text, W / 2, cy + 50, 26, this.feedback.kind === "miss" ? COL.miss : COL.hit);
      g.globalAlpha = 1;
    }
  }
}
