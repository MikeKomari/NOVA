import { Piano } from "./audio.js";
import { Game, chartFromSong, chartFromMidi, sectionRanges } from "./game.js";
import { CALIB, scheduleClicks, estimateOffset } from "./calibrate.js";
import { createDrill } from "./drillview.js";
import { createSing } from "./singview.js";
import { NOTE_CODES, LANE_CODES, MAPPED_SPAN, pianoGeometry, drawPiano } from "./keys.js";
import { parseSong, transposeSong, identifyChord, Chord, pcName, midiName } from "./theory.js";
import { BUILTIN } from "./songs.js";
import { parseMidi } from "./midifile.js";
import { mergeLyrics } from "./lyrics.js";

const $ = (s) => document.querySelector(s);
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem("chordhero." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("chordhero." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const piano = new Piano();
const input = { base: 60, held: new Set(), midiDevice: false };
const pressed = new Map(); // key code -> notes started by that key
let view = "song";

const songGame = new Game($("#game"), piano, input);
const midiGame = new Game($("#midi-canvas"), piano, input);
midiGame.mode = "piano";

// ------------------------------------------------------------------ start / audio
$("#btn-start").addEventListener("click", async () => {
  $("#btn-start").disabled = true;
  $("#btn-start").textContent = "Loading piano…";
  piano.resume();
  await piano.load((f) => ($("#load-bar").style.width = `${Math.round(f * 100)}%`));
  $("#start").hidden = true;
  $("#start").style.display = "none";
  if (piano.failed) $("#midi-status").textContent += " · Sound: basic synth (samples blocked)";
  // Until the player calibrates, start from what the browser reports for the audio output.
  if (store.get("lagMs", null) === null) setLag(Math.min(CALIB.rangeMs[1], piano.latencyMs()), false);
  setupMidiInput();
});

// Buttons must not keep focus, or Space/Enter would "click" them again while playing.
document.addEventListener("click", (e) => { const b = e.target.closest?.("button, input[type=checkbox]"); if (b) b.blur(); });

// ------------------------------------------------------------------ views
document.querySelectorAll("nav button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
function setView(v) {
  if (view === "sing" && v !== "sing") sing.hide();
  view = v;
  document.querySelectorAll("nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
  document.querySelectorAll(".view").forEach((s) => s.classList.toggle("active", s.id === `view-${v}`));
  if (songGame.running) songGame.toggle();
  if (midiGame.running) midiGame.toggle();
  releaseAll();
  if (v === "editor") renderEditorList();
  if (v === "drill") drill.show();
  if (v === "sing") sing.show();
}

// ------------------------------------------------------------------ songs
let songs = [];
let current = null; // {id, song, builtin}
let transpose = 0;

function loadSongs() {
  const user = store.get("songs", []);
  songs = [
    ...BUILTIN.map((s) => ({ ...s, builtin: true })),
    ...user.map((s) => ({ ...s, builtin: false })),
  ].map((s) => {
    try { return { ...s, song: parseSong(s.text) }; } catch (e) { return { ...s, song: null, error: e.message }; }
  });
}

function renderSongList() {
  const best = store.get("best", {});
  const el = $("#song-list");
  el.innerHTML = "";
  const group = (name, list) => {
    if (!list.length) return;
    const h = document.createElement("div");
    h.className = "song-group"; h.textContent = name;
    el.append(h);
    for (const s of list) {
      const b = document.createElement("button");
      b.className = "song-item" + (current?.id === s.id ? " active" : "");
      const scores = ["easy", "lanes", "piano"].map((m) => best[`${s.id}|${m}`]).filter((x) => x != null);
      b.innerHTML = `<div class="t"></div><div class="a"><span></span><span class="best"></span></div>`;
      b.querySelector(".t").textContent = s.song?.title ?? "(error)";
      b.querySelector(".a span").textContent = s.song ? s.song.artist : s.error;
      b.querySelector(".best").textContent = scores.length ? `${Math.max(...scores)}%` : "";
      b.addEventListener("click", () => selectSong(s.id));
      el.append(b);
    }
  };
  group("Your songs", songs.filter((s) => !s.builtin && s.song));
  group("Songs", songs.filter((s) => s.builtin));
}

function selectSong(id) {
  const s = songs.find((x) => x.id === id && x.song);
  if (!s) return;
  current = s;
  transpose = 0;
  store.set("lastSong", id);
  applySong();
  renderSongList();
}

function applySong(keepLoop = false) {
  if (!current) return;
  const loopIdx = keepLoop ? $("#opt-loop").value : "";
  const song = transposeSong(current.song, transpose);
  songGame.load(chartFromSong(song));
  renderLoopOptions(loopIdx);
  $("#tr-val").textContent = transpose > 0 ? `+${transpose}` : transpose;
  const rec = current.song.recording;
  $("#tr-rec").hidden = !rec || rec === transpose;
  $("#tr-rec").textContent = rec ? `match recording (${rec > 0 ? "+" : ""}${rec})` : "";
  $("#results").hidden = true;
  updatePlayButton();
  updateSongHelp();
}

// ------------------------------------------------------------------ section loop
function renderLoopOptions(keep) {
  const sel = $("#opt-loop");
  const ranges = sectionRanges(songGame.chart);
  sel.innerHTML = "";
  const add = (label, value) => { const o = document.createElement("option"); o.value = value; o.textContent = label; sel.append(o); };
  add("Whole song", "");
  ranges.forEach((r, i) => add(`${r.name} (bar ${r.bar})`, String(i)));
  sel.disabled = !ranges.length;
  sel.value = keep !== "" && ranges[Number(keep)] ? keep : "";
  applyLoop();
}
function applyLoop() {
  const v = $("#opt-loop").value;
  const r = v === "" ? null : sectionRanges(songGame.chart)[Number(v)];
  songGame.setLoop(r ? { name: r.name, start: r.start, end: r.end } : null);
  $("#results").hidden = true;
  updatePlayButton();
}
$("#opt-loop").addEventListener("change", (e) => { applyLoop(); e.target.blur(); });
$("#opt-ramp").addEventListener("change", (e) => { songGame.autoSpeed = e.target.checked; e.target.blur(); });
songGame.maxSpeed = 1;

function updateSongHelp() {
  const m = songGame.mode;
  const text = {
    easy: "Press Space, F or J when a block reaches the line; the right chord plays for you. Learn the song's timing first.",
    lanes: "Each chord has its own key (shown under the line). Press the key when its block reaches the line.",
    piano: "Build the chord on the lettered keys (orange = a suggested shape; any position counts). Z / X move the octave, Space = sustain.",
  }[m];
  $("#song-help").textContent = `${text}  ·  Enter play/pause · Backspace restart${current?.song.note ? "  ·  " + current.song.note : ""}`;
}

document.querySelectorAll("#mode-seg button").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll("#mode-seg button").forEach((x) => x.classList.toggle("active", x === b));
    songGame.mode = b.dataset.mode;
    store.set("mode", songGame.mode);
    songGame.reset();
    $("#results").hidden = true;
    updatePlayButton();
    updateSongHelp();
    b.blur();
  }));

function fillSpeed(sel, game) {
  for (let p = 50; p <= 125; p += 5) {
    const o = document.createElement("option");
    o.value = p / 100; o.textContent = `${p}%`;
    if (p === 100) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener("change", () => { game.speed = Number(sel.value); sel.blur(); });
}
fillSpeed($("#opt-speed"), songGame);
songGame.onSpeedChange = (sp) => { $("#opt-speed").value = String(sp); };
fillSpeed($("#midi-speed"), midiGame);

const bindCheck = (sel, game, key) => {
  const el = $(sel);
  game[key] = el.checked;
  el.addEventListener("change", () => { game[key] = el.checked; el.blur(); });
};
bindCheck("#opt-wait", songGame, "wait");
bindCheck("#opt-demo", songGame, "demo");
bindCheck("#opt-metro", songGame, "metronome");
bindCheck("#midi-wait", midiGame, "wait");
bindCheck("#midi-demo", midiGame, "demo");
midiGame.metronome = false;

$("#tr-down").addEventListener("click", () => { transpose = Math.max(-11, transpose - 1); applySong(true); });
$("#tr-up").addEventListener("click", () => { transpose = Math.min(11, transpose + 1); applySong(true); });
$("#tr-rec").addEventListener("click", () => { transpose = current.song.recording; applySong(true); });

function playToggle(game) {
  piano.resume();
  game.toggle();
  (game === songGame ? $("#results") : $("#midi-results")).hidden = true;
  updatePlayButton();
}
function restart(game) {
  game.reset();
  (game === songGame ? $("#results") : $("#midi-results")).hidden = true;
  updatePlayButton();
}
function updatePlayButton() {
  $("#btn-play").textContent = songGame.running ? "Pause" : "Play";
  $("#midi-play").textContent = midiGame.running ? "Pause" : "Play";
}
$("#btn-play").addEventListener("click", (e) => { e.currentTarget.blur(); playToggle(songGame); });
$("#btn-restart").addEventListener("click", (e) => { e.currentTarget.blur(); restart(songGame); });
$("#midi-play").addEventListener("click", (e) => { e.currentTarget.blur(); playToggle(midiGame); });
$("#midi-restart").addEventListener("click", (e) => { e.currentTarget.blur(); restart(midiGame); });

songGame.onFinish = (s) => {
  updatePlayButton();
  const key = `${current.id}|${songGame.mode}`;
  const best = store.get("best", {});
  const isBest = !songGame.demo && s.accuracy > (best[key] ?? -1);
  if (isBest) { best[key] = s.accuracy; store.set("best", best); renderSongList(); }
  showResults($("#results"), s, songGame.demo, isBest);
};
midiGame.onFinish = (s) => { updatePlayButton(); showResults($("#midi-results"), s, midiGame.demo, false); };

function showResults(el, s, demo, isBest) {
  el.innerHTML = demo
    ? `<div><div class="score">Done</div><p class="dim">That was the demo. Turn Demo off to play it yourself.</p><p class="dim">Enter to play again</p></div>`
    : `<div><div class="score">${s.accuracy}%</div><p>${isBest ? "New best! · " : ""}perfect ${s.perfect} · good ${s.good} · ok ${s.ok} · miss ${s.miss}${s.wrong ? ` · wrong ${s.wrong}` : ""} · best combo ${s.best}</p><p class="dim">Enter to play again · try a lower speed or turn on "Wait for me" if it was too fast</p></div>`;
  el.hidden = false;
}

// ------------------------------------------------------------------ MIDI file
let midiData = null;
$("#midi-file").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    midiData = parseMidi(await f.arrayBuffer());
    midiData.name = f.name.replace(/\.midi?$/i, "");
    $("#midi-name").textContent = `${midiData.name} · ${Math.round(midiData.duration)}s`;
    renderTracks();
  } catch (err) {
    $("#midi-name").textContent = `Couldn't read that file: ${err.message}`;
  }
  e.target.value = "";
});

function renderTracks() {
  const box = $("#midi-tracks");
  box.innerHTML = "";
  const tracks = midiData.tracks.filter((t) => !t.drums);
  // Default: practise the track with the highest average pitch (usually the melody).
  const avg = (t) => { const ns = midiData.notes.filter((n) => n.track === t.index); return ns.reduce((a, n) => a + n.note, 0) / ns.length; };
  const melody = tracks.reduce((a, t) => (!a || avg(t) > avg(a) ? t : a), null);
  for (const t of tracks) {
    const l = document.createElement("label");
    l.innerHTML = `<input type="checkbox" value="${t.index}" ${t === melody ? "checked" : ""}/> <span></span>`;
    l.querySelector("span").textContent = `${t.name} (${t.count} notes)`;
    l.querySelector("input").addEventListener("change", buildMidiChart);
    box.append(l);
  }
  buildMidiChart();
}

function buildMidiChart() {
  const chosen = new Set([...document.querySelectorAll("#midi-tracks input:checked")].map((i) => Number(i.value)));
  midiGame.load(chartFromMidi(midiData, chosen, midiData.name), "piano");
  $("#midi-results").hidden = true;
  updatePlayButton();
}

// ------------------------------------------------------------------ free play
let keyPc = 0;
const DEGREES = [[0, "", "I"], [2, "m", "ii"], [4, "m", "iii"], [5, "", "IV"], [7, "", "V"], [9, "m", "vi"], [11, "dim", "vii°"]];
const keyChords = () => DEGREES.map(([o, q, r]) => ({ chord: new Chord((keyPc + o) % 12, q), roman: r }));

function renderChordButtons() {
  const box = $("#chord-buttons");
  box.innerHTML = "";
  keyChords().forEach(({ chord, roman }, i) => {
    const b = document.createElement("button");
    b.className = "chord-btn";
    b.dataset.i = i;
    b.innerHTML = `<div class="n">${i + 1}</div><div class="c">${chord.name()}</div><div class="r">${roman}</div>`;
    b.addEventListener("pointerdown", () => { startChordKey(`Digit${i + 1}`); });
    b.addEventListener("pointerup", () => keyUp(`Digit${i + 1}`));
    b.addEventListener("pointerleave", () => keyUp(`Digit${i + 1}`));
    box.append(b);
  });
  $("#free-key-name").textContent = `${pcName(keyPc, [3, 5, 8, 10].includes(keyPc))} major`;
}
const changeKey = (d) => { keyPc = (keyPc + d + 12) % 12; renderChordButtons(); };
$("#key-down").addEventListener("click", () => changeKey(-1));
$("#key-up").addEventListener("click", () => changeKey(1));

function startChordKey(code) {
  if (pressed.has(code)) return;
  const i = Number(code.slice(5)) - 1;
  const notes = keyChords()[i].chord.voicing(input.base);
  piano.chord(notes, 90);
  notes.forEach((n) => input.held.add(n));
  pressed.set(code, notes);
  document.querySelector(`.chord-btn[data-i="${i}"]`)?.classList.add("on");
  notesChanged();
}

let freeGeo = null;
const freeCanvas = $("#free-canvas");
function drawFree() {
  const dpr = window.devicePixelRatio || 1;
  const r = freeCanvas.getBoundingClientRect();
  if (freeCanvas.width !== Math.round(r.width * dpr)) { freeCanvas.width = Math.round(r.width * dpr); freeCanvas.height = Math.round(r.height * dpr); }
  const g = freeCanvas.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, r.width, r.height);
  freeGeo = pianoGeometry(Math.max(21, input.base - 12), Math.min(108, input.base + 23), 0, 0, r.width, r.height);
  drawPiano(g, freeGeo, { held: input.held, base: input.base, sounding: (n) => piano.isSounding(n) });
  const held = [...input.held].sort((a, b) => a - b);
  const chord = identifyChord(new Set(held.map((n) => n % 12)));
  $("#free-chord").textContent = chord ? chord.name() : held.length ? "?" : "–";
  $("#free-notes").textContent = held.map(midiName).join("  ");
}
let mouseNote = null;
freeCanvas.addEventListener("pointerdown", (e) => {
  if (!freeGeo) return;
  const r = freeCanvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const hit = [...freeGeo.keys].filter(([, k]) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h)
    .sort((a, b) => b[1].black - a[1].black)[0];
  if (hit) { mouseNote = hit[0]; noteDown(mouseNote, 95); }
});
window.addEventListener("pointerup", () => { if (mouseNote !== null) { noteUp(mouseNote); mouseNote = null; } });

// ------------------------------------------------------------------ keyboard input
function noteDown(n, vel = 100, ts = performance.now()) {
  piano.noteOn(n, vel);
  input.held.add(n);
  notesChanged(ts);
}
function noteUp(n, ts = performance.now()) {
  input.held.delete(n);
  piano.noteOff(n);
  notesChanged(ts);
}
function notesChanged(ts = performance.now()) {
  if (view === "song") songGame.notesChanged(ts);
  if (view === "midi") midiGame.notesChanged(ts);
  if (view === "drill") drill.notesChanged();
}
function releaseAll() {
  for (const code of [...pressed.keys()]) keyUp(code);
  songGame.tapNotes.forEach((_, c) => songGame.release(c));
  piano.setSustain(false);
}

function activeGame() { return view === "song" ? songGame : view === "midi" ? midiGame : null; }

window.addEventListener("keydown", (e) => {
  if (calib.open) { calibKey(e); return; }
  if (e.target.closest?.("textarea, input[type=text]")) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const code = e.code;
  const game = activeGame();
  if (e.repeat) { if (["Space", "Enter", "Tab"].includes(code)) e.preventDefault(); return; }
  if (view === "drill" && drill.key(code)) { e.preventDefault(); return; }
  if (view === "sing") { if (sing.key(code)) e.preventDefault(); return; } // no piano keys while singing

  // Sound first: this is the latency-critical path.
  if (game && game.mode !== "piano" && view === "song") {
    if (game.mode === "easy" && ["Space", "KeyF", "KeyJ"].includes(code)) { e.preventDefault(); game.tap(code, e.timeStamp); return; }
    if (game.mode === "lanes" && LANE_CODES.includes(code)) { e.preventDefault(); game.lane(code, e.timeStamp); return; }
  } else if (code in NOTE_CODES && view !== "editor") {
    e.preventDefault();
    if (pressed.has(code)) return;
    const n = input.base + NOTE_CODES[code];
    pressed.set(code, [n]);
    noteDown(n, 100, e.timeStamp);
    return;
  }
  if (view === "free" && /^Digit[1-7]$/.test(code)) { startChordKey(code); return; }

  if (code === "Space") { e.preventDefault(); piano.setSustain(true); }
  else if (code === "Enter" && game) { e.preventDefault(); playToggle(game); }
  else if (code === "Backspace" && game) { e.preventDefault(); restart(game); }
  else if (code === "KeyZ" && input.base - 12 >= 24) { input.base -= 12; showOctave(); }
  else if (code === "KeyX" && input.base + 12 + MAPPED_SPAN <= 108) { input.base += 12; showOctave(); }
  else if (view === "free" && code === "KeyC") changeKey(-1);
  else if (view === "free" && code === "KeyV") changeKey(1);
});

function keyUp(code) {
  const notes = pressed.get(code);
  if (!notes) return;
  pressed.delete(code);
  const still = new Set([...pressed.values()].flat());
  for (const n of notes) if (!still.has(n)) noteUp(n);
  if (code.startsWith("Digit")) document.querySelector(`.chord-btn[data-i="${Number(code.slice(5)) - 1}"]`)?.classList.remove("on");
}

window.addEventListener("keyup", (e) => {
  if (e.code === "Space") piano.setSustain(false);
  songGame.release(e.code);
  keyUp(e.code);
});
window.addEventListener("blur", releaseAll);

function showOctave() { $("#octave").textContent = `A key = ${midiName(input.base)}`; }
showOctave();

// ------------------------------------------------------------------ MIDI keyboard (Web MIDI)
async function setupMidiInput() {
  if (!navigator.requestMIDIAccess) { $("#midi-status").textContent = "MIDI: not supported in this browser"; return; }
  try {
    const access = await navigator.requestMIDIAccess();
    const refresh = () => {
      const ins = [...access.inputs.values()];
      input.midiDevice = ins.length > 0;
      $("#midi-status").textContent = ins.length ? `MIDI: ${ins[0].name}` : "MIDI: none";
      ins.forEach((i) => (i.onmidimessage = onMidi));
    };
    access.onstatechange = refresh;
    refresh();
  } catch { $("#midi-status").textContent = "MIDI: blocked"; }
}
function onMidi(msg) {
  const [st, d1, d2] = msg.data;
  const type = st & 0xf0;
  if (calib.open) { if (type === 0x90 && d2 > 0) calibTap(msg.timeStamp); return; }
  if (type === 0x90 && d2 > 0) noteDown(d1, d2, msg.timeStamp);
  else if (type === 0x80 || (type === 0x90 && d2 === 0)) noteUp(d1, msg.timeStamp);
  else if (type === 0xb0 && d1 === 64) piano.setSustain(d2 >= 64);
}

// ------------------------------------------------------------------ lag calibration
const calib = { open: false, running: false, clicks: [], taps: [], timer: 0, pending: 0 };
function setLag(ms, save = true) {
  songGame.lagMs = midiGame.lagMs = ms;
  songGame.reset(); midiGame.reset();
  if (save) store.set("lagMs", ms);
  $("#btn-lag").textContent = `Lag: ${ms} ms${save || store.get("lagMs", null) !== null ? "" : " (estimate)"}`;
  updatePlayButton();
}
function showCalibMs() { $("#calib-ms").textContent = `${calib.pending} ms`; }
function renderDots(active = -1) {
  const box = $("#calib-dots");
  box.innerHTML = "";
  for (let i = 0; i < CALIB.clicks; i++) {
    const d = document.createElement("span");
    if (i < CALIB.listen) d.className = "listen";
    if (i === active) d.classList.add("now");
    box.append(d);
  }
}
function openCalib() {
  if (songGame.running) songGame.toggle();
  if (midiGame.running) midiGame.toggle();
  releaseAll();
  calib.open = true;
  calib.pending = songGame.lagMs;
  showCalibMs(); renderDots();
  $("#calib-msg").innerHTML = "You'll hear 16 clicks. Listen to the first 4, then tap <b>Space</b> (or any key, a MIDI key, or this box) on each of the next 12.";
  $("#calib-run").textContent = "Start"; $("#calib-run").hidden = false; $("#calib-save").hidden = false;
  $("#calib").hidden = false;
}
function closeCalib() {
  calib.open = calib.running = false;
  clearInterval(calib.timer);
  $("#calib").hidden = true;
}
function runCalib() {
  piano.resume();
  calib.running = true;
  calib.taps = [];
  calib.clicks = scheduleClicks(piano);
  $("#calib-run").hidden = true;
  $("#calib-msg").textContent = "Listen to the first 4 clicks, then tap on every click.";
  clearInterval(calib.timer);
  calib.timer = setInterval(() => {
    const t = performance.now();
    const i = calib.clicks.findIndex((c) => Math.abs(t - c) < CALIB.intervalMs / 2);
    renderDots(i);
    calib.taps.forEach((tap) => {
      const j = calib.clicks.findIndex((c) => Math.abs(tap - c) < CALIB.intervalMs / 2);
      $("#calib-dots").children[j]?.classList.add("tap");
    });
    if (t > calib.clicks[calib.clicks.length - 1] + CALIB.intervalMs) finishCalib();
  }, 50);
}
function finishCalib() {
  clearInterval(calib.timer);
  calib.running = false;
  const r = estimateOffset(calib.clicks.slice(CALIB.listen), calib.taps);
  if (r.offset !== undefined && r.ok) calib.pending = r.offset;
  showCalibMs();
  $("#calib-msg").textContent = r.ok
    ? `Measured ${r.offset} ms (±${r.spread} ms over ${r.n} taps). Save to use it, or nudge it with − / +.`
    : r.reason;
  $("#calib-run").textContent = "Try again"; $("#calib-run").hidden = false;
}
function calibTap(ts) {
  if (calib.running) calib.taps.push(ts);
}
function calibKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  e.preventDefault();
  if (e.repeat) return;
  if (e.code === "Escape") closeCalib();
  else if (calib.running) calibTap(e.timeStamp);
  else if (e.code === "Enter" || e.code === "Space") runCalib();
}
$("#btn-lag").addEventListener("click", openCalib);
$("#calib-run").addEventListener("click", runCalib);
$("#calib-close").addEventListener("click", closeCalib);
$("#calib-save").addEventListener("click", () => { setLag(calib.pending); closeCalib(); });
$("#calib-minus").addEventListener("click", () => { calib.pending = Math.max(CALIB.rangeMs[0], calib.pending - 5); showCalibMs(); });
$("#calib-plus").addEventListener("click", () => { calib.pending = Math.min(CALIB.rangeMs[1], calib.pending + 5); showCalibMs(); });
$("#calib").addEventListener("pointerdown", (e) => { if (calib.running && !e.target.closest("button")) calibTap(e.timeStamp); });

// ------------------------------------------------------------------ editor
let editing = null; // id of the user song being edited (null = new)
function renderEditorList() {
  const user = store.get("songs", []);
  const box = $("#ed-list");
  box.innerHTML = "";
  const add = (label, sub, onClick, active) => {
    const b = document.createElement("button");
    b.className = "song-item" + (active ? " active" : "");
    b.innerHTML = `<div class="t"></div><div class="a"><span></span></div>`;
    b.querySelector(".t").textContent = label;
    b.querySelector(".a span").textContent = sub;
    b.addEventListener("click", onClick);
    box.append(b);
  };
  const title = (t) => t.match(/^title:\s*(.*)$/mi)?.[1] || "Untitled";
  const h = (n) => { const d = document.createElement("div"); d.className = "song-group"; d.textContent = n; box.append(d); };
  h("Your songs");
  if (!user.length) { const p = document.createElement("p"); p.className = "dim small"; p.textContent = "None yet"; box.append(p); }
  user.forEach((s) => add(title(s.text), "edit", () => openEditor(s.id), s.id === editing));
  h("Copy a built-in song");
  BUILTIN.forEach((s) => add(title(s.text), "make an editable copy", () => {
    editing = null; $("#ed-text").value = s.text.replace(/^title:\s*(.*)$/m, "title: $1 (my version)"); validate(); renderEditorList();
  }, false));
}
function openEditor(id) {
  const s = store.get("songs", []).find((x) => x.id === id);
  editing = id;
  $("#ed-text").value = s ? s.text : "";
  validate();
  renderEditorList();
}
function validate() {
  const st = $("#ed-status");
  try {
    const s = parseSong($("#ed-text").value);
    const mins = (s.totalBeats * 60) / s.bpm / 60;
    st.textContent = `OK: ${s.events.length} chords, ${s.sections.length} sections, about ${mins.toFixed(1)} min`;
    st.className = "ok";
    return true;
  } catch (e) { st.textContent = e.message; st.className = "err"; return false; }
}
$("#ed-text").addEventListener("input", validate);
$("#ed-new").addEventListener("click", () => {
  editing = null;
  $("#ed-text").value = "title: New song\nartist: \nbpm: 80\nbeats: 4\n[Verse]\nC G Am F\n";
  validate(); renderEditorList();
});
function saveSong() {
  if (!validate()) return null;
  const user = store.get("songs", []);
  const text = $("#ed-text").value;
  if (editing && user.some((s) => s.id === editing)) user.find((s) => s.id === editing).text = text;
  else { editing = `u${Date.now().toString(36)}`; user.push({ id: editing, text }); }
  store.set("songs", user);
  loadSongs(); renderSongList(); renderEditorList(); sing.songsChanged();
  $("#ed-status").textContent = "Saved"; $("#ed-status").className = "ok";
  return editing;
}
$("#ed-save").addEventListener("click", saveSong);
$("#ed-lyrics-add").addEventListener("click", () => {
  const msg = $("#ed-lyrics-msg");
  const lyrics = $("#ed-lyrics").value;
  if (!lyrics.trim()) { msg.textContent = "Paste some lyrics first."; return; }
  if (!validate()) { msg.textContent = "Fix the song text above first."; return; }
  const r = mergeLyrics($("#ed-text").value, lyrics);
  $("#ed-text").value = r.text;
  validate();
  const notes = [];
  if (r.joined) notes.push(`${r.joined} lyric lines were doubled up because the song has fewer sung chord lines`);
  if (r.empty) notes.push(`${r.empty} chord lines have no words`);
  msg.textContent = `Added ${r.lyricLines} lyric lines over ${r.sungLines} chord lines.${notes.length ? " " + notes.join("; ") + "." : ""} Save, then check it in Sing and move lines by ear.`;
});
$("#ed-play").addEventListener("click", () => { const id = saveSong(); if (id) { setView("song"); selectSong(id); } });
$("#ed-delete").addEventListener("click", () => {
  if (!editing || !confirm("Delete this song?")) return;
  store.set("songs", store.get("songs", []).filter((s) => s.id !== editing));
  editing = null; $("#ed-text").value = ""; validate();
  loadSongs(); renderSongList(); renderEditorList(); sing.songsChanged();
});

// ------------------------------------------------------------------ loop
function frame(now) {
  if (view === "song") { songGame.update(now); songGame.draw(); }
  else if (view === "midi") { midiGame.update(now); midiGame.draw(); }
  else if (view === "free") drawFree();
  else if (view === "drill") drill.draw();
  else if (view === "sing") sing.frame();
  updatePlayButton();
  requestAnimationFrame(frame);
}

const drill = createDrill({ piano, input, store, noteDown, noteUp });
const sing = createSing({ piano, store, getSongs: () => songs, getLagMs: () => songGame.lagMs });

// init
setLag(store.get("lagMs", 0), false);
loadSongs();
const savedMode = store.get("mode", "easy");
songGame.mode = savedMode;
document.querySelectorAll("#mode-seg button").forEach((b) => b.classList.toggle("active", b.dataset.mode === savedMode));
renderChordButtons();
selectSong(store.get("lastSong", "practice-4chord")) ;
if (!current) selectSong("practice-4chord");
renderSongList();
requestAnimationFrame(frame);

// test hook
window.__chordhero = { songGame, midiGame, piano, input, parseSong, selectSong, setView, calib, drill, sing };
