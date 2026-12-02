// Audio worklet processors (they run on the audio thread):
//   "autotune": finds the sung pitch and nudges it toward the nearest note of the song's key.
//   "recorder": copies the raw mic signal to the page, stamped with the audio clock, for cover recording.
import { detectPitch, freqToMidi, correctionFor, SHIFTER_DELAY_S } from "./pitch.js";

const DETECT_RATE = 2;    // detect on every 2nd sample (24 kHz at 48 kHz) to keep the audio thread light
const DETECT_LEN = 1024;  // detection frame, in downsampled samples (~43 ms: enough for low voices)
const HOP = 512;          // run detection every 512 input samples (~11 ms)

/**
 * Pitch shifter: two read taps sweep through a delay line and crossfade (sin² windows), the classic
 * "rotating tape head". The window is a whole number of voice periods, so the two taps stay in phase
 * on a steady note and don't comb-filter. Small shifts (a "slight" autotune) sound natural;
 * big ones get a little warbly.
 */
class Autotune extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions || {};
    this.enabled = o.enabled ?? false;
    this.strength = o.strength ?? 0.5;   // 0..1 of the way to the nearest note
    this.speedMs = o.speedMs ?? 60;      // how fast the correction moves (lower = more robotic)
    this.scale = o.scale ?? null;        // allowed pitch classes, null = any semitone
    this.report = o.report ?? true;      // post the detected pitch for the on-screen meter
    this.size = 8192;
    this.line = new Float32Array(this.size);
    this.w = 0;
    this.det = new Float32Array(DETECT_LEN);
    this.detW = 0;
    this.sinceDetect = 0;
    this.sinceReport = 0;
    this.shift = 0;                      // current shift in semitones (smoothed)
    this.target = 0;                     // wanted shift
    this.midi = 0;                       // last detected pitch
    this.base = Math.round(sampleRate * SHIFTER_DELAY_S); // fixed delay (kept when bypassed, so no jumps)
    this.maxWin = 2 * (this.base - 2);                    // taps must never read ahead of the write point
    this.win = Math.min(this.maxWin, Math.round(sampleRate * 0.02));
    this.nextWin = this.win;
    this.frame = new Float32Array(DETECT_LEN);
    const taus = Math.ceil(sampleRate / DETECT_RATE / 70) + 1;
    this.scratch = { d: new Float32Array(taus), cmnd: new Float32Array(taus) };
    this.phase = 0;
    this.wet = 0;                        // 0 = plain delayed signal, 1 = shifted (fades so switching never clicks)
    this.port.onmessage = (e) => Object.assign(this, e.data);
  }

  read(delay) {
    let p = this.w - delay;
    while (p < 0) p += this.size;
    const i = Math.floor(p), f = p - i;
    const a = this.line[i % this.size], b = this.line[(i + 1) % this.size];
    return a + (b - a) * f;
  }

  process(inputs, outputs) {
    const inp = inputs[0][0];
    const out = outputs[0];
    if (!inp) { for (const ch of out) ch.fill(0); return true; }
    const sr = sampleRate;
    const smooth = 1 - Math.exp(-1 / ((this.speedMs / 1000) * sr));
    const base = this.base;
    for (let i = 0; i < inp.length; i++) {
      const x = inp[i];
      this.line[this.w] = x;
      if (i % DETECT_RATE === 0) { this.det[this.detW] = x; this.detW = (this.detW + 1) % DETECT_LEN; }
      if (++this.sinceDetect >= HOP) { this.sinceDetect = 0; this.analyse(); }

      this.shift += (this.target - this.shift) * smooth;
      const want = this.enabled && Math.abs(this.shift) > 0.01 ? 1 : 0;
      this.wet += (want - this.wet) * 0.002;

      let y = this.read(base);
      // Small shifts sweep slowly and may take seconds to wrap, so also take the new window while it's still silent.
      if (this.wet < 0.01 && this.win !== this.nextWin) { this.win = this.nextWin; this.phase = 0.25; }
      if (this.wet > 0.001) {
        const ratio = Math.pow(2, this.shift / 12);
        this.phase += (1 - ratio) / this.win;
        if (this.phase >= 1 || this.phase < 0) {
          this.phase -= Math.floor(this.phase);
          this.win = this.nextWin; // only change the window at a wrap, so the taps never jump
        }
        const p2 = (this.phase + 0.5) % 1;
        const g1 = Math.sin(Math.PI * this.phase) ** 2, g2 = Math.sin(Math.PI * p2) ** 2;
        const shifted = this.read(base - this.win / 2 + this.phase * this.win) * g1 + this.read(base - this.win / 2 + p2 * this.win) * g2;
        y = y * (1 - this.wet) + shifted * this.wet;
      }
      this.w = (this.w + 1) % this.size;
      for (const ch of out) ch[i] = y;
    }
    return true;
  }

  analyse() {
    const frame = this.frame;
    for (let k = 0; k < DETECT_LEN; k++) frame[k] = this.det[(this.detW + k) % DETECT_LEN];
    const hz = detectPitch(frame, sampleRate / DETECT_RATE, { minHz: 70, maxHz: 1000, scratch: this.scratch });
    if (hz) {
      this.midi = freqToMidi(hz); // detected on the raw input, before any shift
      this.target = this.enabled ? correctionFor(this.midi, this.scale, this.strength) : 0;
      const period = sampleRate / hz;
      // The taps are half a window apart, so an even number of periods keeps them in phase.
      const maxPairs = Math.floor(this.maxWin / (2 * period));
      const pairs = Math.max(1, Math.min(maxPairs, Math.round((sampleRate * 0.02) / (2 * period))));
      this.nextWin = maxPairs >= 1 ? 2 * pairs * period : this.maxWin;
    } else {
      this.midi = 0;
      this.target = 0; // unvoiced (breath, "s", silence): leave it alone
    }
    if (this.report && (this.sinceReport += HOP) >= sampleRate / 20) {
      this.sinceReport = 0;
      this.port.postMessage({ midi: this.midi, shift: this.shift });
    }
  }
}

/** Sends the raw input to the page in chunks, with the audio-clock time of the first sample. */
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.on = false;
    this.chunk = new Float32Array(4096);
    this.n = 0;
    this.port.onmessage = (e) => {
      if (e.data === "start") { this.on = true; this.started = false; this.n = 0; }
      if (e.data === "stop") { this.flush(); this.on = false; this.port.postMessage({ done: true }); }
    };
  }
  flush() {
    if (this.n) this.port.postMessage({ samples: this.chunk.slice(0, this.n) });
    this.n = 0;
  }
  process(inputs) {
    const inp = inputs[0][0];
    if (this.on && inp) {
      if (!this.started) { this.started = true; this.port.postMessage({ startTime: currentTime, sampleRate }); }
      for (let i = 0; i < inp.length; i++) {
        this.chunk[this.n++] = inp[i];
        if (this.n === this.chunk.length) this.flush();
      }
    }
    return true;
  }
}

registerProcessor("autotune", Autotune);
registerProcessor("recorder", Recorder);
