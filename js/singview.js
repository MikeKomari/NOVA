// Sing tab: karaoke lyrics over a soft piano backing, the mic and its effects, and cover recording.
import { KaraokePlayer, STYLES, guessScale, lineIndexAt, fillOf, chordAt } from "./karaoke.js";
import { Voice, createFx } from "./voice.js";
import { transposeSong, pcName, midiName } from "./theory.js";

const $ = (s) => document.querySelector(s);

export function createSing({ piano, store, getSongs, getLagMs }) {
  const voice = new Voice(piano);
  Object.assign(voice.settings, store.get("sing", {}));
  const player = new KaraokePlayer({
    ctx: piano.ctx,
    note: (n, vel, when, dur) => piano.playScheduled(n, vel, when, dur, voice.pianoBus),
    click: (accent, when) => piano.click(accent, when),
  });
  const state = { id: store.get("singSong", "twinkle"), transpose: 0, song: null, lineIdx: null, take: null, takeSrc: null, takeFx: null, mode: "sing" };
  const save = () => {
    const { scale, ...keep } = voice.settings;
    store.set("sing", keep);
  };

  // ---------------------------------------------------------------- song list and loading
  function renderList() {
    const box = $("#sing-list");
    box.innerHTML = "";
    const songs = getSongs().filter((s) => s.song);
    const group = (name, list) => {
      if (!list.length) return;
      const h = document.createElement("div");
      h.className = "song-group"; h.textContent = name;
      box.append(h);
      for (const s of list) {
        const b = document.createElement("button");
        b.className = "song-item" + (s.id === state.id ? " active" : "");
        b.innerHTML = `<div class="t"></div><div class="a"><span></span><span class="best"></span></div>`;
        b.querySelector(".t").textContent = s.song.title;
        b.querySelector(".a span").textContent = s.song.artist;
        b.querySelector(".best").textContent = s.song.lyrics.length ? "lyrics" : "";
        b.addEventListener("click", () => select(s.id));
        box.append(b);
      }
    };
    group("With lyrics", songs.filter((s) => s.song.lyrics.length));
    group("Chords only", songs.filter((s) => !s.song.lyrics.length));
  }

  function select(id) {
    if (state.mode === "take") stopTake();
    if (voice.isRecording) stopRecording();
    state.id = id;
    state.transpose = 0;
    state.take = null;
    $("#take-bar").hidden = true;
    store.set("singSong", id);
    load();
    renderList();
  }

  function load() {
    const entry = getSongs().find((s) => s.id === state.id && s.song) || getSongs().find((s) => s.song);
    if (!entry) return;
    state.id = entry.id;
    state.song = transposeSong(entry.song, state.transpose);
    player.load(state.song, $("#sing-style").value);
    state.lineIdx = null;
    const key = guessScale(state.song);
    voice.set({ scale: voice.settings.snap === "key" ? key.pcs : null });
    const flats = [1, 3, 5, 8, 10].includes(key.tonic);
    $("#tune-key").textContent = voice.settings.snap === "key"
      ? `Snaps to ${pcName(key.tonic, flats)} major / ${pcName(key.tonic + 9, flats)} minor (guessed from the chords)`
      : "Snaps to the nearest semitone";
    $("#sing-tr-val").textContent = state.transpose > 0 ? `+${state.transpose}` : state.transpose;
    $("#k-title").textContent = `${state.song.title}${state.song.artist ? " · " + state.song.artist : ""}`;
    updateButtons();
  }

  /** Called when songs are added or edited elsewhere. */
  function songsChanged() { renderList(); if (!player.running) load(); }

  // ---------------------------------------------------------------- transport
  function playPause() {
    piano.resume();
    if (state.mode === "take") { player.running ? pauseTake() : resumeTake(); return updateButtons(); }
    if (player.running) {
      player.pause();
      if (voice.isRecording) stopRecording();
    } else player.play();
    updateButtons();
  }
  function restart() {
    if (state.mode === "take") { stopTake(); }
    if (voice.isRecording) stopRecording();
    player.stop();
    state.lineIdx = null;
    updateButtons();
  }
  player.onFinish = () => {
    if (voice.isRecording) stopRecording();
    if (state.mode === "take") stopTake();
    updateButtons();
  };

  function updateButtons() {
    $("#sing-play").textContent = player.running ? "Pause" : state.mode === "take" ? "Play take" : "Play";
    const rec = $("#sing-rec");
    rec.textContent = voice.isRecording ? "■ Stop recording" : "● Record cover";
    rec.classList.toggle("on", voice.isRecording);
    $("#sing-style").disabled = voice.isRecording;
    $("#mic-on").textContent = voice.micOn ? "Turn mic off" : "Turn on mic";
    $("#mic-on").classList.toggle("primary", !voice.micOn);
    $("#k-mode").textContent = voice.isRecording ? "● REC" : state.mode === "take" ? "▶ Your take" : "";
  }

  // ---------------------------------------------------------------- mic and settings
  async function micToggle() {
    if (voice.micOn) { voice.stopMic(); updateButtons(); return; }
    $("#mic-msg").textContent = "Asking for the mic…";
    try {
      const label = await voice.startMic($("#mic-device").value || undefined);
      $("#mic-msg").textContent = /airpods|bluetooth|hands-free|headset/i.test(label)
        ? `${label}: Bluetooth mics switch to phone-call quality and add a lot of delay. The laptop mic sounds better.`
        : label;
      await fillDevices();
    } catch (e) {
      $("#mic-msg").textContent = e.name === "NotAllowedError" ? "Mic blocked. Allow it in the address bar and try again." : e.message;
    }
    updateButtons();
  }

  async function fillDevices() {
    const sel = $("#mic-device");
    const keep = sel.value || store.get("micDevice", "");
    const list = await voice.devices();
    sel.innerHTML = "";
    const def = document.createElement("option");
    def.value = ""; def.textContent = "Default mic";
    sel.append(def);
    for (const d of list) {
      if (d.deviceId === "default" || !d.deviceId) continue;
      const o = document.createElement("option");
      o.value = d.deviceId; o.textContent = d.label || "Microphone";
      sel.append(o);
    }
    sel.value = [...sel.options].some((o) => o.value === keep) ? keep : "";
  }

  const ranges = [
    // [input id, settings key, to value, from value, label]
    ["#vol-voice", "voiceVol", (v) => v / 100, (x) => x * 100, (x) => `${Math.round(x * 100)}%`],
    ["#vol-piano", "pianoVol", (v) => v / 100, (x) => x * 100, (x) => `${Math.round(x * 100)}%`],
    ["#fx-reverb-mix", "reverbMix", (v) => v / 100, (x) => x * 100, (x) => `${Math.round(x * 100)}%`],
    ["#fx-tune-amt", "tuneStrength", (v) => v / 100, (x) => x * 100, (x) => `${Math.round(x * 100)}%`],
    // Speed slider: left = natural (slow glide), right = robotic (instant).
    ["#fx-tune-speed", "tuneSpeedMs", (v) => Math.round(200 * Math.pow(0.04, v / 100)), (x) => (100 * Math.log(x / 200)) / Math.log(0.04), (x) => `${x} ms`],
  ];
  const checks = [["#mon-on", "monitor"], ["#fx-reverb", "reverb"], ["#fx-tune", "autotune"]];

  function showSettings() {
    const s = voice.settings;
    for (const [sel, key, , from, label] of ranges) {
      $(sel).value = from(s[key]);
      $(sel + "-val").textContent = label(s[key]);
    }
    for (const [sel, key] of checks) $(sel).checked = !!s[key];
    $("#fx-snap").value = s.snap;
    $("#mon-warn").hidden = !s.monitor;
    showDelay();
  }

  function bindSettings() {
    for (const [sel, key, to, , label] of ranges)
      $(sel).addEventListener("input", (e) => {
        voice.set({ [key]: to(Number(e.target.value)) });
        $(sel + "-val").textContent = label(voice.settings[key]);
        save();
      });
    for (const [sel, key] of checks)
      $(sel).addEventListener("change", (e) => { voice.set({ [key]: e.target.checked }); $("#mon-warn").hidden = !voice.settings.monitor; save(); e.target.blur(); });
    $("#fx-snap").addEventListener("change", (e) => { voice.set({ snap: e.target.value }); save(); load(); e.target.blur(); });
    $("#mic-on").addEventListener("click", micToggle);
    $("#mic-device").addEventListener("change", (e) => {
      store.set("micDevice", e.target.value);
      if (voice.micOn) { voice.stopMic(); micToggle(); }
      e.target.blur();
    });
  }

  // ---------------------------------------------------------------- vocal delay (recording alignment)
  function showDelay() {
    const measured = voice.settings.vocalDelayMs !== null;
    $("#vd-val").textContent = `${Math.round(voice.vocalDelay(getLagMs()))} ms${measured ? "" : " (estimate)"}`;
  }
  async function measure() {
    if (player.running) playPause();
    if (!voice.micOn) await micToggle();
    if (!voice.micOn) return;
    const btn = $("#vd-measure");
    btn.disabled = true;
    const msg = $("#vd-msg");
    try {
      const r = await voice.measureDelay((beat, cfg) => {
        msg.textContent = beat < 0 ? "Get ready…" : beat < cfg.listen ? `Listen… ${beat + 1}` : beat < cfg.clicks ? `Clap on each click: ${beat - cfg.listen + 1} / ${cfg.clicks - cfg.listen}` : "Working it out…";
      });
      if (r.ok) {
        voice.set({ vocalDelayMs: r.offset });
        save();
        msg.textContent = `Measured ${r.offset} ms (±${r.spread} ms). Recordings are moved back by this much.`;
        if (state.take) restartTakeIfPlaying();
      } else msg.textContent = r.reason;
    } catch (e) { msg.textContent = e.message; }
    btn.disabled = false;
    showDelay();
  }

  // ---------------------------------------------------------------- recording and takes
  async function toggleRecord() {
    if (voice.isRecording) { await stopRecording(); return; }
    if (state.mode === "take") stopTake();
    if (!voice.micOn) await micToggle();
    if (!voice.micOn) return;
    player.stop();
    player.play();             // starts with the count-in bar
    voice.startRecording();    // the take lines up with this playthrough's clock (player.t0)
    updateButtons();
  }

  async function stopRecording() {
    const wasRunning = player.running;
    const t0 = player.t0, startPos = player.startPos;
    if (wasRunning) player.pause();
    const rec = await voice.stopRecording();
    updateButtons();
    if (!rec || rec.samples.length < rec.sampleRate * 0.5) return;
    state.take = { ...rec, songStart: startPos + (rec.startTime - t0), song: state.song, style: player.style };
    $("#take-bar").hidden = false;
    $("#take-status").textContent = `Take: ${(rec.samples.length / rec.sampleRate).toFixed(1)} s. Change effects and volumes while it plays; they apply to the saved file too.`;
    state.mode = "take";
    player.seek(0);
    updateButtons();
  }

  function startTakeVocal() {
    const take = state.take;
    const ctx = piano.ctx;
    state.takeFx = createFx(ctx, voice.settings, { live: false });
    state.takeFx.output.connect(ctx.destination);
    const src = ctx.createBufferSource();
    src.buffer = voice.takeBuffer(ctx, take);
    src.connect(state.takeFx.input);
    const when = player.ctxTimeAt(take.songStart - voice.vocalDelay(getLagMs()) / 1000 - state.takeFx.delay);
    const at = Math.max(when, player.t0);
    if (at - when < src.buffer.duration) src.start(at, at - when);
    state.takeSrc = src;
  }
  function stopTakeVocal() {
    try { state.takeSrc?.stop(); } catch { /* not started */ }
    state.takeSrc?.disconnect();
    state.takeFx?.disconnect();
    state.takeSrc = state.takeFx = null;
  }
  function resumeTake() {
    voice.set({ monitor: false }); $("#mon-on").checked = false; // don't hear the live mic over the take
    if (player.finished || player.pos < 0) player.seek(0); // replays skip the count-in clicks
    player.play();
    startTakeVocal();
  }
  function pauseTake() { player.pause(); stopTakeVocal(); }
  function stopTake() { pauseTake(); state.mode = "sing"; player.stop(); updateButtons(); }
  function restartTakeIfPlaying() {
    if (state.mode === "take" && player.running) { const p = player.pos; pauseTake(); player.seek(p); resumeTake(); }
  }

  async function exportTake() {
    const take = state.take;
    if (!take) return;
    if (state.mode === "take" && player.running) pauseTake();
    updateButtons();
    $("#take-export").disabled = true;
    $("#take-status").textContent = "Mixing… (this takes a few seconds)";
    try {
      voice.lagMs = getLagMs();
      const tmp = new KaraokePlayer({ ctx: { currentTime: 0 }, note() {}, click() {} });
      tmp.load(take.song, $("#sing-style").value);
      // Start 1 s before the first chord (room for a pickup note), not at the start of the count-in.
      const wav = await voice.renderMix({ notes: tmp.notes, end: tmp.end, take, from: Math.max(take.songStart, -1) });
      const url = URL.createObjectURL(new Blob([wav], { type: "audio/wav" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${take.song.title} (my cover).wav`.replace(/[\\/:*?"<>|]/g, "");
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      $("#take-status").textContent = `Saved "${a.download}" to your downloads.`;
    } catch (e) {
      $("#take-status").textContent = `Couldn't mix: ${e.message}`;
    }
    $("#take-export").disabled = false;
  }

  // ---------------------------------------------------------------- drawing
  const lineEls = () => [$("#k-prev"), $("#k-cur"), $("#k-next")];
  function fillLine(el, line) {
    el.innerHTML = "";
    if (!line) return;
    for (const w of line.words) {
      if (w.space) el.append(" ");
      const s = document.createElement("span");
      s.className = "syl";
      s.textContent = w.text;
      el.append(s);
    }
  }

  function frame() {
    if (!state.song) return;
    player.tick();
    const heard = player.pos - getLagMs() / 1000; // what you're hearing right now
    const lines = player.lines;
    const has = lines.length > 0;
    $("#k-empty").hidden = has;
    const idx = has ? lineIndexAt(lines, heard) : -1;
    if (has && idx !== state.lineIdx) {
      state.lineIdx = idx;
      const [p, c, n] = lineEls();
      fillLine(p, lines[idx - 1]);
      fillLine(c, idx >= 0 ? lines[idx] : null);
      fillLine(n, idx >= 0 ? lines[idx + 1] : lines[0]);
      c.classList.toggle("upcoming", idx < 0);
    }
    if (has && idx >= 0) {
      const spans = $("#k-cur").querySelectorAll(".syl");
      lines[idx].words.forEach((w, i) => spans[i]?.style.setProperty("--f", `${(fillOf(w, heard) * 100).toFixed(1)}%`));
    }
    const chord = chordAt(state.song, Math.max(0, heard));
    const nextChord = chordAt(state.song, Math.max(0, heard) + player.spb * 2);
    $("#k-chord").textContent = chord ? chord.name() : "";
    $("#k-next-chord").textContent = nextChord && nextChord !== chord ? `→ ${nextChord.name()}` : "";
    const sec = [...state.song.sections].reverse().find((s) => s.t * player.spb <= Math.max(0, heard));
    $("#k-section").textContent = sec?.name ?? "";
    $("#k-count").textContent = player.running && heard < 0 ? Math.ceil(-heard / player.spb) : "";
    $("#k-bar").style.width = `${Math.max(0, Math.min(100, (heard / player.end) * 100))}%`;
    // Mic level and pitch.
    $("#mic-meter").style.width = `${voice.level() * 100}%`;
    const m = voice.pitch.midi;
    $("#pitch-read").textContent = voice.micOn ? (m ? `${midiName(Math.round(m))} ${centsText(m)}` : "–") : "";
    $("#pitch-shift").textContent = voice.micOn && voice.settings.autotune && m && Math.abs(voice.pitch.shift) > 0.02
      ? `autotune ${voice.pitch.shift > 0 ? "+" : ""}${Math.round(voice.pitch.shift * 100)} cents` : "";
  }
  const centsText = (m) => {
    const c = Math.round((m - Math.round(m)) * 100);
    return c === 0 ? "in tune" : `${c > 0 ? "+" : ""}${c} cents`;
  };

  // ---------------------------------------------------------------- wiring
  for (const [k, label] of Object.entries(STYLES)) {
    const o = document.createElement("option");
    o.value = k; o.textContent = label;
    $("#sing-style").append(o);
  }
  $("#sing-style").value = store.get("singStyle", "arpeggio");
  $("#sing-style").addEventListener("change", (e) => { store.set("singStyle", e.target.value); player.setStyle(e.target.value); e.target.blur(); });
  $("#sing-metro").addEventListener("change", (e) => { player.metronome = e.target.checked; e.target.blur(); });
  $("#sing-tr-down").addEventListener("click", () => { state.transpose = Math.max(-11, state.transpose - 1); restart(); load(); });
  $("#sing-tr-up").addEventListener("click", () => { state.transpose = Math.min(11, state.transpose + 1); restart(); load(); });
  $("#sing-play").addEventListener("click", playPause);
  $("#sing-restart").addEventListener("click", restart);
  $("#sing-rec").addEventListener("click", toggleRecord);
  $("#take-play").addEventListener("click", () => { if (state.mode !== "take") { state.mode = "take"; player.stop(); player.seek(0); } playPause(); });
  $("#take-export").addEventListener("click", exportTake);
  $("#take-discard").addEventListener("click", () => { if (state.mode === "take") stopTake(); state.take = null; $("#take-bar").hidden = true; updateButtons(); });
  $("#vd-measure").addEventListener("click", measure);
  $("#vd-minus").addEventListener("click", () => { voice.set({ vocalDelayMs: Math.max(0, Math.round(voice.vocalDelay(getLagMs())) - 10) }); save(); showDelay(); restartTakeIfPlaying(); });
  $("#vd-plus").addEventListener("click", () => { voice.set({ vocalDelayMs: Math.round(voice.vocalDelay(getLagMs())) + 10 }); save(); showDelay(); restartTakeIfPlaying(); });
  $("#k-progress").addEventListener("pointerdown", (e) => {
    if (voice.isRecording) return;
    const r = e.currentTarget.getBoundingClientRect();
    const p = ((e.clientX - r.left) / r.width) * player.end;
    if (state.mode === "take" && player.running) { pauseTake(); player.seek(p); resumeTake(); } else player.seek(p);
    state.lineIdx = null;
  });
  // Effect changes reach a playing take too.
  const origSet = voice.set.bind(voice);
  voice.set = (c) => { origSet(c); state.takeFx?.set(voice.settings); };
  bindSettings();
  showSettings();

  return {
    voice, player,
    show() { renderList(); load(); showDelay(); fillDevices().catch(() => {}); },
    hide() { if (player.running) playPause(); },
    frame,
    songsChanged,
    /** Keys in this tab: Enter play/pause, Backspace restart. Returns true if handled. */
    key(code) {
      if (code === "Enter") { playPause(); return true; }
      if (code === "Backspace") { restart(); return true; }
      return false;
    },
  };
}
