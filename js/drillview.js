// "Learn" screen: chord drill (see a name, play it) and ear training (hear a chord, name its type).
// Questions, lessons and spelling come from drill.js; this file is only the screen and its controls.
import { identifyChord, parseChord } from "./theory.js";
import { pianoGeometry, drawPiano, MAPPED_SPAN } from "./keys.js";
import {
  PLAY_LEVELS, EAR_LEVELS, QUALITY_INFO, Round, explain, rootText, intervalsOf,
  practiceShape, fingering, noteLabels, pitchLabel,
} from "./drill.js";

const FINGER = { 1: "thumb", 2: "index finger", 3: "middle finger", 4: "ring finger", 5: "little finger" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function createDrill({ piano, input, store, noteDown, noteUp }) {
  let mode = store.get("drill.mode", "play");              // play | ear
  const levelOf = { play: store.get("drill.level.play", 0), ear: store.get("drill.level.ear", 0) };
  let round = null;
  let q = null;            // current question
  let phase = "ask";       // ask | answered | done
  let autoNext = 0;
  let geo = null;
  let mouseNote = null;

  const levels = () => (mode === "play" ? PLAY_LEVELS : EAR_LEVELS);
  const level = () => levels()[levelOf[mode]];
  const bestKey = (i = levelOf[mode]) => `${mode}|${i}`;

  // ---------------------------------------------------------------- sound
  function sound(notes, { spread = 0, dur = 1.6 } = {}) {
    piano.resume();
    const t0 = piano.ctx.currentTime + 0.05;
    notes.forEach((n, i) => piano.playScheduled(n, 85, t0 + i * spread, dur + (notes.length - 1 - i) * spread));
    if (spread) notes.forEach((n) => piano.playScheduled(n, 80, t0 + notes.length * spread + 0.3, dur));
  }

  // ---------------------------------------------------------------- questions
  function newRound() {
    clearTimeout(autoNext);
    const pool = mode === "play" ? level().chords : level().qualities;
    round = new Round(pool);
    renderLevels();
    nextQuestion();
  }

  function nextQuestion() {
    clearTimeout(autoNext);
    const item = round.next();
    if (item === null) return finishRound();
    phase = "ask";
    if (mode === "play") {
      const shape = practiceShape(item, input.base, MAPPED_SPAN);
      q = { symbol: item, ...shape, helped: false, tries: 0, lastWrong: "", show: false };
    } else {
      const pc = Math.floor(Math.random() * 12);
      const symbol = rootText(pc, item) + item;
      const r = 55 + ((((pc - 55) % 12) + 12) % 12);        // root between G3 and F#4
      q = { symbol, quality: item, notes: intervalsOf(item).map((i) => r + i), rootPosition: true, show: false, picked: null };
      setTimeout(() => sound(q.notes), 150);
    }
    render();
  }

  function answer(result) {
    phase = "answered";
    q.result = result;
    q.show = true;
    round.record(result);
    render();
    if (result === "right") autoNext = setTimeout(nextQuestion, mode === "play" ? 2200 : 2600);
  }

  function finishRound() {
    phase = "done";
    q = null;
    const s = round.summary();
    const best = store.get("drill.best", {});
    const isBest = s.score > (best[bestKey()] ?? -1);
    if (isBest) { best[bestKey()] = s.score; store.set("drill.best", best); }
    render(s, isBest);
    renderLevels();
  }

  // ---------------------------------------------------------------- input
  function notesChanged() {
    if (mode !== "play" || phase !== "ask" || !q) return;
    const pcs = new Set([...input.held].map((n) => n % 12));
    const chord = parseChord(q.symbol);
    if (chord.matches(pcs)) return answer(q.helped || q.tries > 0 ? "helped" : "right");
    // Gentle feedback once the right number of keys is down.
    if (input.held.size >= q.notes.length) {
      const other = identifyChord(pcs);
      const msg = other ? `You're playing ${other.name()} — not quite. Check the recipe.` : "Those keys don't make a chord yet. Count the half steps again.";
      if (msg !== q.lastWrong) { q.lastWrong = msg; q.tries++; render(); }
    }
  }

  function choose(quality) {
    if (mode !== "ear" || phase !== "ask") return;
    q.picked = quality;
    answer(quality === q.quality ? "right" : "wrong");
  }

  /** Keyboard shortcuts on this screen. Returns true when the key was used here. */
  function key(code) {
    if (code === "Enter") {
      if (phase === "done") newRound();
      else if (phase === "answered") nextQuestion();
      else if (mode === "ear") sound(q.notes);
      return true;
    }
    if (code === "KeyR" && q) { sound(q.notes); return true; }
    if (code === "KeyN" && q && mode === "ear") { sound(q.notes, { spread: 0.45 }); return true; }
    const m = code.match(/^Digit([1-9])$/);
    if (m && mode === "ear" && phase === "ask") {
      const qs = level().qualities;
      const i = Number(m[1]) - 1;
      if (i < qs.length) choose(qs[i]);
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- rendering
  function renderLevels() {
    const sel = $("#drill-level");
    const best = store.get("drill.best", {});
    sel.innerHTML = "";
    levels().forEach((lv, i) => {
      const o = document.createElement("option");
      const b = best[bestKey(i)];
      o.value = String(i);
      o.textContent = `${i + 1}. ${lv.title}${b != null ? `  ·  best ${b}%${b >= 80 ? " ✓" : ""}` : ""}`;
      sel.append(o);
    });
    sel.value = String(levelOf[mode]);
    document.querySelectorAll("#drill-mode button").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
  }

  function renderLesson(open) {
    const box = $("#drill-lesson");
    box.innerHTML = `<b>Lesson ${levelOf[mode] + 1}: ${esc(level().title)}</b>` + level().lesson.map((p) => `<p>${esc(p)}</p>`).join("");
    if (open !== undefined) box.hidden = !open;
  }

  function explainHtml(symbol, notes, rootPosition) {
    const e = explain(symbol);
    const labels = noteLabels(symbol, notes);
    const sorted = [...notes].sort((a, b) => a - b);
    const fingers = fingering(sorted);
    const where = sorted.map((n) => pitchLabel(labels.get(n), n)).join(" ");
    const hand = sorted.map((n, i) => `${FINGER[fingers[i]]} on ${labels.get(n)}`).join(", ");
    return `
      <div class="ex-title">${esc(symbol)} <span class="dim">— ${esc(e.notes[0])} ${esc(e.type.toLowerCase())}</span></div>
      <div><b>Notes:</b> ${esc(e.notes.join(" "))} <span class="dim">(on the piano: ${esc(where)})</span></div>
      <div><b>Recipe:</b> ${esc(e.path)} <span class="dim">(${esc(e.recipe)})</span></div>
      <div><b>Sounds:</b> ${esc(e.feel)}</div>
      <div><b>Right hand:</b> ${esc(hand)} <span class="dim">(${fingers.join("-")})</span></div>
      ${rootPosition ? "" : `<div class="dim">Shown as an inversion so it fits your computer keys. On a real piano, start from ${esc(e.notes[0])}: ${esc(e.notes.join(" "))} with fingers ${e.notes.length === 4 ? "1-2-3-5" : "1-3-5"}.</div>`}`;
  }

  function render(summary, isBest) {
    const promptSmall = $("#drill-prompt-small"), prompt = $("#drill-prompt"), sub = $("#drill-sub");
    const choices = $("#drill-choices"), actions = $("#drill-actions"), fb = $("#drill-feedback");
    choices.innerHTML = ""; actions.innerHTML = ""; fb.innerHTML = "";
    const button = (box, label, onClick, cls = "") => {
      const b = document.createElement("button");
      b.innerHTML = label; if (cls) b.className = cls;
      b.addEventListener("click", (e) => { e.currentTarget.blur(); onClick(); });
      box.append(b);
      return b;
    };
    $("#drill-progress").textContent = round && phase !== "done"
      ? `Question ${Math.min(round.index + 1, round.total)} of ${round.total}` : "";

    if (phase === "done") {
      const s = summary;
      const next = levelOf[mode] + 1 < levels().length;
      promptSmall.textContent = "Round finished";
      prompt.textContent = `${s.score}%`;
      sub.textContent = s.passed ? (isBest ? "New best! Level passed." : "Level passed.") : "80% passes the level. Missed chords come back in the next round too.";
      fb.innerHTML = `<div>First try: <b>${s.right}</b> · with help: <b>${s.helped}</b> · missed: <b>${s.wrong}</b></div>`
        + (s.missed.length ? `<div>Practise these: <b>${esc(s.missed.map((m) => (mode === "play" ? m : QUALITY_INFO[m].name)).join(", "))}</b></div>` : "<div>No mistakes. Nice!</div>");
      button(actions, "Again <span class=\"k\">Enter</span>", newRound, s.passed && next ? "" : "primary");
      if (s.passed && next) button(actions, "Next level", () => setLevel(levelOf[mode] + 1), "primary");
      return;
    }
    if (!q) return;

    if (mode === "play") {
      const e = explain(q.symbol);
      promptSmall.textContent = "Play this chord";
      prompt.textContent = q.symbol;
      sub.textContent = `${e.notes[0]} ${e.type.toLowerCase()} · any order or octave counts`;
      if (phase === "ask") {
        button(actions, "Show me how", () => { q.helped = true; q.show = true; render(); });
        button(actions, "I don't know", () => { sound(q.notes); answer("wrong"); });
        if (q.lastWrong) fb.innerHTML = `<div class="warn">${esc(q.lastWrong)}</div>`;
        if (q.helped) fb.innerHTML += `<div class="dim">Play the orange keys (the numbers are fingers).</div>` + explainHtml(q.symbol, q.notes, q.rootPosition);
      }
    } else {
      promptSmall.textContent = "What kind of chord is this?";
      prompt.textContent = phase === "ask" ? "?" : q.symbol;
      sub.textContent = phase === "ask" ? "Listen to the mood. R = hear again, N = one note at a time." : QUALITY_INFO[q.quality].name;
      button(actions, "Hear again <span class=\"k\">R</span>", () => sound(q.notes));
      button(actions, "One note at a time <span class=\"k\">N</span>", () => sound(q.notes, { spread: 0.45 }));
      level().qualities.forEach((qq, i) => {
        const b = button(choices, `<span class="k">${i + 1}</span> ${esc(QUALITY_INFO[qq].name)}`, () => choose(qq), "choice");
        if (phase !== "ask") {
          b.disabled = true;
          if (qq === q.quality) b.classList.add("right");
          else if (qq === q.picked) b.classList.add("wrong");
        }
      });
    }

    if (phase === "answered") {
      const head = q.result === "right" ? `<div class="good">✓ Right!</div>`
        : q.result === "helped" ? `<div class="good">✓ Got it, with a little help.</div>`
        : mode === "ear" ? `<div class="warn">Not quite — that was ${esc(QUALITY_INFO[q.quality].name.toLowerCase())}.</div>`
        : `<div class="warn">Here's how it goes:</div>`;
      fb.innerHTML = head + explainHtml(q.symbol, q.notes, q.rootPosition);
      if (mode === "ear" && q.picked && q.picked !== q.quality) {
        const root = q.notes[0];
        const yours = intervalsOf(q.picked).map((i) => root + i);
        button(actions, `Hear your answer (${esc(QUALITY_INFO[q.picked].name)})`, () => sound(yours));
      }
      if (mode === "play") button(actions, "Hear it", () => sound(q.notes));
      button(actions, "Next <span class=\"k\">Enter</span>", nextQuestion, "primary");
    }
  }

  function draw() {
    const cv = $("#drill-canvas");
    const dpr = window.devicePixelRatio || 1;
    const r = cv.getBoundingClientRect();
    if (cv.width !== Math.round(r.width * dpr) || cv.height !== Math.round(r.height * dpr)) {
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
    }
    const g = cv.getContext("2d");
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, r.width, r.height);
    geo = pianoGeometry(Math.max(21, input.base - 12), Math.min(108, input.base + 23), 0, 0, r.width, r.height);
    const show = q && q.show;
    const sorted = show ? [...q.notes].sort((a, b) => a - b) : [];
    const fingers = mode === "play" && show ? new Map(sorted.map((n, i) => [n, fingering(sorted)[i]])) : null;
    drawPiano(g, geo, {
      held: input.held, base: input.base, names: true,
      hints: new Set(sorted), labels: show ? noteLabels(q.symbol, sorted) : null, fingers,
      sounding: (n) => piano.isSounding(n),
    });
  }

  // ---------------------------------------------------------------- controls
  function setMode(m) {
    mode = m; store.set("drill.mode", m);
    renderLevels(); renderLesson(!store.get("drill.seen", {})[bestKey()]); markSeen();
    newRound();
  }
  function setLevel(i) {
    levelOf[mode] = i; store.set(`drill.level.${mode}`, i);
    renderLesson(!store.get("drill.seen", {})[bestKey()]); markSeen();
    newRound();
  }
  function markSeen() { const s = store.get("drill.seen", {}); s[bestKey()] = true; store.set("drill.seen", s); }

  document.querySelectorAll("#drill-mode button").forEach((b) => b.addEventListener("click", (e) => { e.currentTarget.blur(); setMode(b.dataset.mode); }));
  $("#drill-level").addEventListener("change", (e) => { e.target.blur(); setLevel(Number(e.target.value)); });
  $("#drill-lesson-btn").addEventListener("click", (e) => { e.currentTarget.blur(); $("#drill-lesson").hidden = !$("#drill-lesson").hidden; });
  $("#drill-restart").addEventListener("click", (e) => { e.currentTarget.blur(); newRound(); });
  const cv = $("#drill-canvas");
  cv.addEventListener("pointerdown", (e) => {
    if (!geo) return;
    const r = cv.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const hit = [...geo.keys].filter(([, k]) => x >= k.x && x <= k.x + k.w && y >= k.y && y <= k.y + k.h)
      .sort((a, b) => b[1].black - a[1].black)[0];
    if (hit) { mouseNote = hit[0]; noteDown(mouseNote, 95); }
  });
  window.addEventListener("pointerup", () => { if (mouseNote !== null) { noteUp(mouseNote); mouseNote = null; } });

  let started = false;
  return {
    show() {
      if (started) return;
      started = true;
      renderLevels(); renderLesson(!store.get("drill.seen", {})[bestKey()]); markSeen();
      newRound();
    },
    notesChanged, key, draw,
    get state() { return { mode, phase, q, round }; },
  };
}
