// Low-latency piano: real piano samples (Salamander Grand, CC-BY 3.0) decoded into memory up front,
// so a key press only starts an already-decoded buffer. Falls back to a simple synth if samples can't load.

const SAMPLE_BASE = "https://tonejs.github.io/audio/salamander/";
// Salamander has a sample every 3 semitones; we keep C2..C7 (MIDI 36..96).
const SAMPLE_NOTES = [];
for (let n = 36; n <= 96; n += 3) SAMPLE_NOTES.push(n);
const FILE_NAMES = ["C", "Cs", "D", "Ds", "E", "F", "Fs", "G", "Gs", "A", "As", "B"];
const fileFor = (n) => `${FILE_NAMES[n % 12]}${Math.floor(n / 12) - 1}.mp3`;

export class Piano {
  constructor() {
    this.ctx = new AudioContext({ latencyHint: "interactive" });
    this.out = this.ctx.createGain();
    this.out.gain.value = 0.8;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.out.connect(comp).connect(this.ctx.destination);
    this.buffers = new Map();      // sample note -> AudioBuffer
    this.voices = new Map();       // note -> {src, gain}
    this.held = new Set();
    this.sustain = false;
    this.loaded = 0;
    this.ready = false;
    this.failed = false;
  }

  async load(onProgress) {
    let ok = 0;
    await Promise.all(SAMPLE_NOTES.map(async (n) => {
      try {
        const res = await fetch(SAMPLE_BASE + fileFor(n));
        if (!res.ok) throw new Error(res.status);
        const buf = await this.ctx.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(n, buf);
        ok++;
      } catch { /* missing sample -> neighbours or synth cover it */ }
      this.loaded++;
      onProgress?.(this.loaded / SAMPLE_NOTES.length);
    }));
    this.failed = ok === 0;
    this.ready = true;
  }

  /** Lag the browser reports for this device, in ms. */
  latencyMs() {
    return Math.round(((this.ctx.baseLatency || 0) + (this.ctx.outputLatency || 0)) * 1000);
  }

  resume() { if (this.ctx.state !== "running") this.ctx.resume(); }

  noteOn(note, velocity = 100, when = 0) {
    this.resume();
    const t = when || this.ctx.currentTime;
    this._stop(note, t, 0.03);
    const gain = this.ctx.createGain();
    const vol = 0.15 + 0.85 * Math.pow(velocity / 127, 1.6);
    let src;
    const nearest = this._nearest(note);
    if (nearest !== null) {
      src = this.ctx.createBufferSource();
      src.buffer = this.buffers.get(nearest);
      src.playbackRate.value = Math.pow(2, (note - nearest) / 12);
      gain.gain.setValueAtTime(vol, t);
    } else {
      src = this.ctx.createOscillator(); // fallback tone
      src.type = "triangle";
      src.frequency.value = 440 * Math.pow(2, (note - 69) / 12);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(vol * 0.4, t + 0.005);
      gain.gain.exponentialRampToValueAtTime(vol * 0.05, t + 2.5);
    }
    src.connect(gain).connect(this.out);
    src.start(t);
    const v = { src, gain };
    src.onended = () => { if (this.voices.get(note) === v) this.voices.delete(note); };
    this.voices.set(note, v);
    this.held.add(note);
  }

  noteOff(note, when = 0) {
    this.held.delete(note);
    if (!this.sustain) this._stop(note, when || this.ctx.currentTime, 0.25);
  }

  setSustain(on) {
    this.sustain = on;
    if (!on) for (const n of [...this.voices.keys()]) if (!this.held.has(n)) this._stop(n, this.ctx.currentTime, 0.25);
  }

  allOff() {
    this.held.clear();
    for (const n of [...this.voices.keys()]) this._stop(n, this.ctx.currentTime, 0.1);
  }

  isSounding(n) { return this.voices.has(n); }

  /** Play a chord's notes together (used for one-key chords and demo playback). */
  chord(notes, velocity = 90, when = 0) { notes.forEach((n) => this.noteOn(n, velocity, when)); }
  chordOff(notes, when = 0) { notes.forEach((n) => this.noteOff(n, when)); }

  click(accent, when = 0) {
    const t = when || this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = accent ? 1800 : 1200;
    g.gain.setValueAtTime(accent ? 0.35 : 0.2, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + 0.05);
  }

  _nearest(note) {
    if (!this.buffers.size) return null;
    let best = null;
    for (const n of this.buffers.keys()) if (best === null || Math.abs(n - note) < Math.abs(best - note)) best = n;
    return Math.abs(best - note) <= 6 ? best : null;
  }

  /** Fire-and-forget note for auto-play (demo, accompaniment). Doesn't touch what the player is holding. */
  playScheduled(note, velocity, when, dur, dest = this.out) {
    return this.renderNote(this.ctx, dest, note, velocity, when, dur);
  }

  /**
   * One timed note into any audio context (also an OfflineAudioContext, for exporting a mix).
   * Returns {stop(when), endsAt} so a player can cut it short.
   */
  renderNote(ctx, dest, note, velocity, when, dur) {
    const nearest = this._nearest(note);
    const t = Math.max(when, ctx.currentTime);
    const gain = ctx.createGain();
    const vol = (0.15 + 0.85 * Math.pow(velocity / 127, 1.6)) * 0.85;
    let src;
    if (nearest !== null) {
      src = ctx.createBufferSource();
      src.buffer = this.buffers.get(nearest);
      src.playbackRate.value = Math.pow(2, (note - nearest) / 12);
      gain.gain.setValueAtTime(vol, t);
    } else {
      src = ctx.createOscillator();
      src.type = "triangle";
      src.frequency.value = 440 * Math.pow(2, (note - 69) / 12);
      gain.gain.setValueAtTime(vol * 0.4, t);
    }
    gain.gain.setTargetAtTime(0, t + dur, 0.08);
    src.connect(gain).connect(dest);
    src.start(t);
    src.stop(t + dur + 0.6);
    return {
      endsAt: t + dur + 0.6,
      stop(at) {
        gain.gain.cancelScheduledValues(at);
        gain.gain.setTargetAtTime(0, at, 0.03);
        try { src.stop(at + 0.15); } catch { /* already stopped */ }
      },
    };
  }

  _stop(note, t, fade) {
    const v = this.voices.get(note);
    if (!v) return;
    this.voices.delete(note);
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, fade / 4); // continues from whatever level the note is at
    try { v.src.stop(t + fade * 1.5 + 0.02); } catch { /* already stopped */ }
  }
}
