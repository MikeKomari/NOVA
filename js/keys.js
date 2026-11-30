// Computer-keyboard mapping and on-screen piano drawing.

// Physical key codes (layout independent) -> semitones above the base note.
export const NOTE_CODES = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
  KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17,
};
export const NOTE_LABEL = Object.fromEntries(
  Object.entries(NOTE_CODES).map(([c, o]) => [o, c === "Semicolon" ? ";" : c === "Quote" ? "'" : c.slice(3)]),
);
export const MAPPED_SPAN = 17; // base .. base+17 are reachable from the letter rows

// Lane keys for "Lanes" mode: number row, then the Q-row.
export const LANE_CODES = ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0",
  "KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP"];
export const laneLabel = (code) => code.replace("Digit", "").replace("Key", "");

export const isBlack = (n) => [1, 3, 6, 8, 10].includes(((n % 12) + 12) % 12);

/** Geometry of piano keys from note lo..hi inside a rectangle. */
export function pianoGeometry(lo, hi, x, y, w, h) {
  while (isBlack(lo)) lo--;
  while (isBlack(hi)) hi++;
  const whites = [];
  for (let n = lo; n <= hi; n++) if (!isBlack(n)) whites.push(n);
  const ww = w / whites.length;
  const keys = new Map();
  whites.forEach((n, i) => keys.set(n, { x: x + i * ww, y, w: ww, h, black: false }));
  for (let n = lo; n <= hi; n++) {
    if (!isBlack(n)) continue;
    const left = keys.get(n - 1);
    if (left) keys.set(n, { x: left.x + ww * 0.68, y, w: ww * 0.64, h: h * 0.62, black: true });
  }
  return { keys, lo, hi, ww };
}

const C = {
  white: "#f4f4f6", black: "#1c1d22", held: "#5b9cff", hint: "#ffaa3c", good: "#4fd18b",
  label: "#55586a", blabel: "#c9cbd6", sustain: "#a9c6f5",
};

/**
 * Draw the keyboard.
 * state: {held:Set, hints:Set, base:number, flash:bool, sounding:fn(n)}
 */
export function drawPiano(g, geo, state) {
  const roundBottom = (k, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.roundRect(k.x + 1, k.y, k.w - 2, k.h, [0, 0, 5, 5]);
    g.fill();
  };
  const colour = (n, k) => {
    if (state.held.has(n)) return state.flash ? C.good : C.held;
    if (state.hints?.has(n)) return C.hint;
    if (state.sounding?.(n)) return k.black ? "#3d5d94" : C.sustain;
    return k.black ? C.black : C.white;
  };
  for (const [n, k] of geo.keys) {
    if (k.black) continue;
    roundBottom(k, colour(n, k));
    const off = n - state.base;
    g.textAlign = "center";
    if (off in NOTE_LABEL) {
      g.fillStyle = C.label; g.font = "600 14px system-ui";
      g.fillText(NOTE_LABEL[off], k.x + k.w / 2, k.y + k.h - 28);
    }
    if (n % 12 === 0) {
      g.fillStyle = "#9a9cab"; g.font = "11px system-ui";
      g.fillText(`C${Math.floor(n / 12) - 1}`, k.x + k.w / 2, k.y + k.h - 10);
    }
  }
  for (const [n, k] of geo.keys) {
    if (!k.black) continue;
    roundBottom(k, colour(n, k));
    const off = n - state.base;
    if (off in NOTE_LABEL) {
      g.fillStyle = C.blabel; g.font = "600 12px system-ui"; g.textAlign = "center";
      g.fillText(NOTE_LABEL[off], k.x + k.w / 2, k.y + k.h - 10);
    }
  }
}
