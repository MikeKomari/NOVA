// Mic, voice effects, monitoring, recording and the cover mix (Web Audio, browser only).
//
//   mic ─┬─ analyser (level meter)
//        ├─ recorder (raw, dry: effects can still be changed after recording)
//        └─ voice fx: volume → [autotune] → dry + reverb → monitor ("Hear myself") → speakers
//   karaoke piano → pianoBus (piano volume) → piano output
import { reverbImpulse, encodeWav, detectOnsets, SHIFTER_DELAY_S } from "./pitch.js";
import { estimateOffset, CALIB } from "./calibrate.js";

const WORKLET_URL = new URL("./voice-worklet.js", import.meta.url);

export const DEFAULTS = {
  voiceVol: 1, pianoVol: 0.8, monitor: false,
  reverb: true, reverbMix: 0.3,
  autotune: false, tuneStrength: 0.5, tuneSpeedMs: 60, snap: "key",
  vocalDelayMs: null, // null = not measured yet (an estimate is used)
};

const impulses = new WeakMap(); // ctx -> AudioBuffer
function impulseFor(ctx) {
  if (!impulses.has(ctx)) {
    const chans = reverbImpulse(ctx.sampleRate);
    const buf = ctx.createBuffer(2, chans[0].length, ctx.sampleRate);
    chans.forEach((c, i) => buf.copyToChannel(c, i));
    impulses.set(ctx, buf);
  }
  return impulses.get(ctx);
}

/**
 * The voice effect chain in any context (live, take playback, or offline export).
 * `live` routes around the autotune when it's off, to save its small delay; the export always keeps
 * the same path so timing doesn't depend on the setting (and compensates the delay instead).
 */
export function createFx(ctx, s, { live = true, onPitch = null } = {}) {
  const input = ctx.createGain();
  const tune = new AudioWorkletNode(ctx, "autotune", {
    numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    processorOptions: { enabled: s.autotune, strength: s.tuneStrength, speedMs: s.tuneSpeedMs, scale: s.scale, report: !!onPitch },
  });
  if (onPitch) tune.port.onmessage = (e) => onPitch(e.data);
  const post = ctx.createGain();
  const dry = ctx.createGain();
  const verb = ctx.createConvolver();
  verb.buffer = impulseFor(ctx);
  const wet = ctx.createGain();
  const output = ctx.createGain();
  post.connect(dry).connect(output);
  post.connect(verb).connect(wet).connect(output);

  // The pitch meter needs the detector even when autotune is off. Browsers only run nodes that lead
  // somewhere, so its output also goes to a muted node on the speakers.
  const sink = onPitch ? ctx.createGain() : null;
  if (sink) { sink.gain.value = 0; sink.connect(ctx.destination); }
  let through = null;
  const route = (useTune) => {
    if (through === useTune) return;
    input.disconnect();
    tune.disconnect();
    if (useTune) input.connect(tune).connect(post);
    else { input.connect(post); if (onPitch) input.connect(tune); }
    if (sink) tune.connect(sink);
    through = useTune;
  };
  const fx = {
    input, output, tune,
    /** Extra delay this chain adds, in seconds. */
    get delay() { return through ? SHIFTER_DELAY_S : 0; },
    set(st) {
      input.gain.value = st.voiceVol;
      const mix = st.reverb ? st.reverbMix : 0;
      dry.gain.value = 1 - mix * 0.4;
      wet.gain.value = mix * 0.9;
      tune.port.postMessage({ enabled: st.autotune, strength: st.tuneStrength, speedMs: st.tuneSpeedMs, scale: st.scale });
      route(live ? st.autotune : true);
    },
    disconnect() { [input, tune, post, dry, verb, wet, output, sink].forEach((n) => n?.disconnect()); },
  };
  fx.set(s);
  return fx;
}

export class Voice {
  constructor(piano) {
    this.piano = piano;
    this.ctx = piano.ctx;
    this.pianoBus = this.ctx.createGain();
    this.pianoBus.connect(piano.out);
    this.monitorGain = this.ctx.createGain();
    this.monitorGain.gain.value = 0;
    this.monitorGain.connect(this.ctx.destination);
    this.stream = null;
    this.ready = false;
    this.pitch = { midi: 0, shift: 0 };
    this.settings = { ...DEFAULTS, scale: null };
  }

  async init() {
    if (this.ready) return;
    if (!this.ctx.audioWorklet) throw new Error("This browser can't run audio effects (no AudioWorklet). Try Chrome or Edge.");
    await this.ctx.audioWorklet.addModule(WORKLET_URL);
    this.ready = true;
  }

  get micOn() { return !!this.stream; }

  async startMic(deviceId) {
    await this.init();
    this.stopMic();
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("No microphone access here. Open the app from http://localhost or https.");
    // Phone-call clean-up (echo cancelling, noise suppression, auto volume) mangles singing, so it's all off.
    // That's also why headphones are needed: nothing stops the speakers leaking back into the mic.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: deviceId ? { exact: deviceId } : undefined,
        echoCancellation: false, noiseSuppression: false, autoGainControl: false,
        channelCount: 1, latency: 0,
      },
    });
    this.piano.resume();
    this.src = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.levelBuf = new Float32Array(this.analyser.fftSize);
    this.src.connect(this.analyser);
    this.recorder = new AudioWorkletNode(this.ctx, "recorder", { numberOfOutputs: 0 });
    this.src.connect(this.recorder);
    this.fx = createFx(this.ctx, this.settings, { live: true, onPitch: (p) => (this.pitch = p) });
    this.src.connect(this.fx.input);
    this.fx.output.connect(this.monitorGain);
    this.apply();
    return this.stream.getAudioTracks()[0]?.label || "Microphone";
  }

  stopMic() {
    if (!this.stream) return;
    this.stream.getTracks().forEach((t) => t.stop());
    this.src.disconnect();
    this.fx.disconnect();
    this.recorder.disconnect();
    this.stream = null;
    this.pitch = { midi: 0, shift: 0 };
  }

  async devices() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
  }

  /** Input delay the browser reports for the open mic, in ms (often 0 = unknown). */
  inputLatencyMs() {
    const s = this.stream?.getAudioTracks()[0]?.getSettings?.();
    return Math.round(((s?.latency || 0) + (this.ctx.baseLatency || 0)) * 1000);
  }

  set(changes) {
    Object.assign(this.settings, changes);
    this.apply();
  }

  apply() {
    const s = this.settings;
    this.pianoBus.gain.value = s.pianoVol;
    this.monitorGain.gain.setTargetAtTime(s.monitor && this.stream ? 1 : 0, this.ctx.currentTime, 0.01);
    this.fx?.set(s);
  }

  /** Mic level 0..1 (RMS, scaled so normal singing fills most of the meter). */
  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.levelBuf);
    let s = 0;
    for (const x of this.levelBuf) s += x * x;
    return Math.min(1, Math.sqrt(s / this.levelBuf.length) * 5);
  }

  // ---------------------------------------------------------------- recording
  /** Start capturing the raw mic. Resolves (via stopRecording) to {samples, sampleRate, startTime}. */
  startRecording() {
    if (!this.stream) throw new Error("Turn the mic on first");
    const chunks = [];
    let info = null;
    this.recording = new Promise((resolve) => {
      this.recorder.port.onmessage = (e) => {
        if (e.data.startTime !== undefined) info = e.data;
        else if (e.data.samples) chunks.push(e.data.samples);
        else if (e.data.done) {
          const len = chunks.reduce((a, c) => a + c.length, 0);
          const samples = new Float32Array(len);
          let o = 0;
          for (const c of chunks) { samples.set(c, o); o += c.length; }
          resolve(info ? { samples, sampleRate: info.sampleRate, startTime: info.startTime } : null);
        }
      };
    });
    this.recorder.port.postMessage("start");
  }

  async stopRecording() {
    if (!this.recording) return null;
    this.recorder.port.postMessage("stop");
    const r = await this.recording;
    this.recording = null;
    return r;
  }

  get isRecording() { return !!this.recording; }

  /**
   * Measure the vocal delay: 12 clicks, clap (or sing "ta") on the last 8 with headphones on.
   * With speakers, staying quiet also works: the mic hears the clicks themselves.
   * Returns estimateOffset's result {ok, offset (ms), spread, n, reason}.
   */
  async measureDelay(onBeat) {
    const cfg = { ...CALIB, clicks: 12, listen: 4, minTaps: 5, rangeMs: [0, 600], maxSpreadMs: 45 };
    this.startRecording();
    const t0 = this.ctx.currentTime + 0.6;
    const clicks = [];
    for (let i = 0; i < cfg.clicks; i++) {
      const t = t0 + (i * cfg.intervalMs) / 1000;
      this.piano.click(i % 4 === 0, t);
      clicks.push(t * 1000);
    }
    const total = 600 + cfg.clicks * cfg.intervalMs + 500;
    const started = performance.now();
    await new Promise((res) => {
      const iv = setInterval(() => {
        const el = performance.now() - started - 600;
        onBeat?.(Math.floor(el / cfg.intervalMs), cfg);
        if (el > total - 600) { clearInterval(iv); res(); }
      }, 50);
    });
    const rec = await this.stopRecording();
    if (!rec) return { ok: false, reason: "Nothing was recorded from the mic." };
    const onsets = detectOnsets(rec.samples, rec.sampleRate).map((t) => (rec.startTime + t) * 1000);
    return estimateOffset(clicks.slice(cfg.listen), onsets, cfg);
  }

  // ---------------------------------------------------------------- cover mix
  /** AudioBuffer of a take's raw vocal in `ctx`. */
  takeBuffer(ctx, take) {
    const buf = ctx.createBuffer(1, take.samples.length, take.sampleRate);
    buf.copyToChannel(take.samples, 0);
    return buf;
  }

  /**
   * Render piano + processed vocal to a stereo WAV (ArrayBuffer).
   * notes: [{start, dur, note, vel}] in song seconds; take.songStart = song time of the first raw sample.
   */
  async renderMix({ notes, end, take, from = -0.5, tail = 2.5 }) {
    const s = this.settings;
    const sr = this.ctx.sampleRate;
    const len = Math.ceil((end - from + tail) * sr);
    const off = new OfflineAudioContext(2, len, sr);
    await off.audioWorklet.addModule(WORKLET_URL);
    const master = off.createDynamicsCompressor(); // gentle limiter so loud passages don't clip
    master.threshold.value = -6; master.ratio.value = 8; master.attack.value = 0.003; master.release.value = 0.2;
    master.connect(off.destination);

    // Piano, through the same level and compressor as the live piano.
    const pianoComp = off.createDynamicsCompressor();
    pianoComp.threshold.value = -14; pianoComp.ratio.value = 4;
    const pianoGain = off.createGain();
    pianoGain.gain.value = s.pianoVol * this.piano.out.gain.value;
    pianoGain.connect(pianoComp).connect(master);
    for (const n of notes) if (n.start >= from) this.piano.renderNote(off, pianoGain, n.note, n.vel, n.start - from, n.dur);

    // Vocal, moved back by the measured delay (and the autotune's own delay).
    const fx = createFx(off, s, { live: false });
    fx.output.connect(master);
    const src = off.createBufferSource();
    src.buffer = this.takeBuffer(off, take);
    src.connect(fx.input);
    const at = take.songStart - this.vocalDelay() / 1000 - fx.delay - from;
    src.start(Math.max(0, at), Math.max(0, -at));

    const out = await off.startRendering();
    return encodeWav([out.getChannelData(0), out.getChannelData(1)], sr);
  }

  /** Vocal delay to remove from recordings, ms: the measured one, or an estimate from the lag setting. */
  vocalDelay(lagMs = this.lagMs ?? 0) {
    return this.settings.vocalDelayMs ?? Math.max(0, lagMs) + this.inputLatencyMs();
  }
}
