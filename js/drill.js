// Chord drill and ear training: levels, lessons, correct note spelling and the question queue.
// Pure logic (no DOM), so it is tested in Node.
import { parseChord, QUALITIES } from "./theory.js";

/** Plain-English facts about each chord type, shown after every answer. */
export const QUALITY_INFO = {
  "": { name: "Major", feel: "bright, happy, settled" },
  m: { name: "Minor", feel: "darker, sad or serious" },
  dim: { name: "Diminished", feel: "tense, unstable, spooky" },
  aug: { name: "Augmented", feel: "dreamy, floating, unresolved" },
  sus2: { name: "Sus2", feel: "open, airy, neither happy nor sad" },
  sus4: { name: "Sus4", feel: "open, waiting to fall back to major" },
  "7": { name: "Dominant 7", feel: "bluesy, tense, wants to move on" },
  maj7: { name: "Major 7", feel: "soft, jazzy, dreamy" },
  m7: { name: "Minor 7", feel: "mellow, smooth, soulful" },
};

export const PLAY_LEVELS = [
  {
    title: "Major chords: C, F, G",
    chords: ["C", "F", "G"],
    lesson: [
      "A chord is three or more notes played together. Its name comes from its lowest building note, the root: C major is built on C.",
      "A half step is the very next key, white or black. Count keys, not just white keys.",
      "Major chord recipe: start on the root, go up 4 half steps, then 3 more. C → E → G. It sounds bright and happy.",
      "Any order or octave counts. E-G-C is still a C chord (that's called an inversion), and it's often easier to reach.",
    ],
  },
  {
    title: "Minor chords: Am, Dm, Em (mixed with C, F, G)",
    chords: ["C", "F", "G", "Am", "Dm", "Em"],
    lesson: [
      "Minor chord recipe: root, then 3 half steps, then 4. A → C → E. It sounds darker or sadder than major.",
      "Compare C major (C E G) with C minor (C Eb G): only the middle note moves, down one half step. That one note changes the whole mood.",
      "A small \"m\" after the letter means minor: Am = A minor. No \"m\" means major.",
    ],
  },
  {
    title: "Every chord in the key of C",
    chords: ["C", "Dm", "Em", "F", "G", "Am", "Bdim"],
    lesson: [
      "Build a chord on each white key using only white keys and you get the 7 chords of C major: C Dm Em F G Am Bdim.",
      "Musicians number them with Roman numerals: I ii iii IV V vi vii°. Big = major, small = minor. Most pop songs use just I, IV, V and vi (C, F, G, Am).",
      "Bdim (diminished) is root + 3 + 3: B → D → F. Two small steps make it tense; it wants to move to C.",
    ],
  },
  {
    title: "Major chords on every key",
    chords: ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"],
    lesson: [
      "The major recipe (root + 4 + 3) works from any key. Starting on a black key just means some notes are black keys too.",
      "Black keys have two names: C# (C sharp, one half step up from C) is the same key as Db (D flat, one half step down from D).",
      "Each chord is spelled with every other letter (C-E-G, D-F#-A), so sometimes you'll see names like E# — that's the same key as F.",
    ],
  },
  {
    title: "Minor chords on every key",
    chords: ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"],
    lesson: [
      "Minor recipe from any root: root + 3 + 4. Or take the major chord and lower its middle note by one half step.",
      "Tip: find the major chord first, then slide your middle finger one key to the left.",
    ],
  },
  {
    title: "Seventh chords",
    chords: ["G7", "C7", "D7", "E7", "Cmaj7", "Fmaj7", "Gmaj7", "Am7", "Dm7", "Em7"],
    lesson: [
      "A seventh chord adds a fourth note on top of a three-note chord.",
      "7 (dominant 7): major chord + 3 more half steps. G7 = G B D F. Bluesy and tense, it wants to move on.",
      "maj7: major chord + 4 more half steps (one key below the root's octave). Cmaj7 = C E G B. Soft and jazzy.",
      "m7: minor chord + 3 more half steps. Am7 = A C E G. Mellow.",
      "You may leave out the middle top note (the 5th) — it's still the same chord.",
    ],
  },
  {
    title: "Sus, diminished and augmented",
    chords: ["Csus2", "Csus4", "Dsus4", "Gsus4", "Asus2", "Bdim", "C#dim", "Caug", "Eaug"],
    lesson: [
      "Sus chords swap the middle note: sus2 uses 2 half steps above the root, sus4 uses 5. No major or minor note, so they sound open and undecided.",
      "Diminished: root + 3 + 3. Tense and spooky.",
      "Augmented: root + 4 + 4. Dreamy and floating; every step is the same size.",
    ],
  },
];

export const EAR_LEVELS = [
  {
    title: "Major or minor?",
    qualities: ["", "m"],
    lesson: [
      "Listen to the mood, not the notes. Major sounds bright or happy; minor sounds darker or sad.",
      "Use \"One note at a time\" to hear the middle note: in minor it's one half step lower.",
    ],
  },
  {
    title: "Add diminished and augmented",
    qualities: ["", "m", "dim", "aug"],
    lesson: [
      "Diminished sounds tense and spooky, like a horror film sting.",
      "Augmented sounds dreamy and unfinished, like a dream sequence.",
    ],
  },
  {
    title: "Suspended chords",
    qualities: ["", "m", "sus2", "sus4"],
    lesson: [
      "Sus chords sound open and undecided — neither happy nor sad — because the note that makes major or minor is missing.",
      "Sus4 feels like it wants to fall back to major; sus2 sounds airy.",
    ],
  },
  {
    title: "Seventh chords",
    qualities: ["7", "maj7", "m7"],
    lesson: [
      "Dominant 7: bluesy and restless. Major 7: soft and dreamy. Minor 7: mellow and smooth.",
      "Listen to the top note: in major 7 it rubs right against the root an octave up.",
    ],
  },
  {
    title: "Everything mixed",
    qualities: ["", "m", "dim", "aug", "sus4", "7", "maj7", "m7"],
    lesson: ["All the chord types so far, mixed. Trust your first feeling, then check with \"One note at a time\"."],
  },
];

const LETTERS = "CDEFGAB";
const NATURAL = [0, 2, 4, 5, 7, 9, 11];
// How many letters above the root each interval (in half steps) is written.
const DEGREE = { 0: 0, 2: 1, 3: 2, 4: 2, 5: 3, 6: 4, 7: 4, 8: 4, 9: 5, 10: 6, 11: 6 };

/** Root name as written in a chord symbol ("F#m7" -> "F#"). */
export const rootOf = (symbol) => symbol.match(/^[A-G][#b]?/)[0];

/** How to write a root for a chord type: the spelling with the simplest notes. */
export function rootText(pc, quality) {
  const minorish = ["m", "dim", "m7", "m7b5", "dim7"].includes(quality);
  const names = minorish
    ? ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"]
    : ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  return names[((pc % 12) + 12) % 12];
}

/** Interval steps (half steps above the root) of a chord type, low to high, within one octave. */
export const intervalsOf = (quality) => [...new Set(QUALITIES[quality].map((i) => i % 12))].sort((a, b) => a - b);

/** Correct letter names of a chord's notes: every other letter, with sharps/flats as needed (C# major = C# E# G#). */
export function spell(root, quality) {
  const li = LETTERS.indexOf(root[0]);
  const rootPc = (NATURAL[li] + (root[1] === "#" ? 1 : root[1] === "b" ? -1 : 0) + 12) % 12;
  return intervalsOf(quality).map((iv) => {
    const deg = quality === "dim7" && iv === 9 ? 6 : DEGREE[iv];
    const l = (li + deg) % 7;
    let diff = (((rootPc + iv - NATURAL[l]) % 12) + 12) % 12;
    if (diff > 6) diff -= 12;
    return LETTERS[l] + (diff > 0 ? "#".repeat(diff) : "b".repeat(-diff));
  });
}

/** Everything the learner is told about a chord after answering. */
export function explain(symbol) {
  const c = parseChord(symbol);
  const root = rootOf(symbol);
  const notes = spell(root, c.quality);
  const ivs = intervalsOf(c.quality);
  const steps = ivs.slice(1).map((v, i) => v - ivs[i]);
  const info = QUALITY_INFO[c.quality] ?? { name: c.quality, feel: "" };
  let path = notes[0];
  steps.forEach((s, i) => { path += ` →${s}→ ${notes[i + 1]}`; });
  return {
    symbol, notes, steps, path, type: info.name, feel: info.feel,
    recipe: `root + ${steps.join(" + ")} half steps`,
  };
}

/**
 * One round of questions. Answers: "right" (first try, no help), "helped" (hint or second try), "wrong" (revealed).
 * Anything not right comes back 3 questions later, once.
 */
export class Round {
  constructor(pool, { length = 10, rng = Math.random } = {}) {
    this.rng = rng;
    this.queue = [];
    const shuffled = [...pool].sort(() => rng() - 0.5);
    for (let i = 0; i < length; i++) {
      let item = i < shuffled.length ? shuffled[i] : pool[Math.floor(rng() * pool.length)];
      if (pool.length > 1 && item === this.queue[i - 1]) item = pool.find((p) => p !== this.queue[i - 1]);
      this.queue.push(item);
    }
    this.queue = this.queue.map((item) => ({ item, retry: false }));
    this.index = -1;
    this.results = [];
  }

  get total() { return this.queue.length; }
  get current() { return this.queue[this.index]?.item ?? null; }
  get done() { return this.index >= this.queue.length; }

  next() {
    this.index++;
    return this.current;
  }

  record(result) {
    const q = this.queue[this.index];
    this.results.push({ item: q.item, result, retry: q.retry });
    if (result !== "right" && !q.retry) {
      const at = Math.min(this.queue.length, this.index + 4);
      // Don't put it right next to the same chord.
      const pos = this.queue[at - 1]?.item === q.item ? Math.min(this.queue.length, at + 1) : at;
      this.queue.splice(pos, 0, { item: q.item, retry: true });
    }
  }

  summary() {
    const first = this.results.filter((r) => !r.retry);
    const count = (k) => first.filter((r) => r.result === k).length;
    const right = count("right"), helped = count("helped"), wrong = count("wrong");
    const score = first.length ? Math.round((100 * (right + 0.5 * helped)) / first.length) : 0;
    const missed = [...new Set(first.filter((r) => r.result !== "right").map((r) => r.item))];
    return { asked: first.length, right, helped, wrong, score, missed, passed: score >= 80 };
  }
}

// ---------------------------------------------------------------- real-piano shapes

const pcOf = (name) => {
  const li = LETTERS.indexOf(name[0]);
  let pc = NATURAL[li];
  for (const ch of name.slice(1)) pc += ch === "#" ? 1 : -1;
  return ((pc % 12) + 12) % 12;
};

/**
 * The shape a piano teacher would show: root position (root at the bottom), starting on or above
 * `base` (C4 = middle C by default). If that doesn't fit on the computer's lettered keys (base..base+span),
 * fall back to the closest inversion that does, and say so.
 */
export function practiceShape(symbol, base = 60, span = 17) {
  const c = parseChord(symbol);
  const r = base + ((((c.root - base) % 12) + 12) % 12);
  const root = intervalsOf(c.quality).map((i) => r + i);
  if (root[root.length - 1] <= base + span) return { notes: root, rootPosition: true };
  return { notes: c.playable(base, base + span), rootPosition: false };
}

/**
 * Standard right-hand fingering (1 = thumb … 5 = little finger) for a close chord shape:
 * triads 1-3-5, except 1-2-5 when the top gap is the wide one (first inversion); four notes 1-2-3-5.
 */
export function fingering(notes) {
  const n = [...notes].sort((a, b) => a - b);
  if (n.length === 3) return n[2] - n[1] >= 5 ? [1, 2, 5] : [1, 3, 5];
  if (n.length === 4) return [1, 2, 3, 5];
  return n.map((_, i) => Math.min(5, i + 1));
}

/** Map each note of a shape to its correctly spelled name for this chord (so Eb shows as Eb, not D#). */
export function noteLabels(symbol, notes) {
  const names = explain(symbol).notes;
  const byPc = new Map(names.map((nm) => [pcOf(nm), nm]));
  return new Map(notes.map((n) => [n, byPc.get(((n % 12) + 12) % 12) ?? ""]));
}

/** Scientific pitch name of a key with the chord's spelling, e.g. 63 in Cm -> "Eb4". */
export function pitchLabel(name, note) {
  // Octave numbers change at C: B#3 is the same key as C4, Cb4 the same key as B3.
  let octave = Math.floor(note / 12) - 1;
  if (name.startsWith("B#")) octave -= 1;
  if (name.startsWith("Cb")) octave += 1;
  return `${name}${octave}`;
}
