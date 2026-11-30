// Lag calibration: play steady clicks, the player taps along, and the typical gap between
// each click and its tap is the lag to compensate (audio output + input + the player's own habit).

export const CALIB = {
  clicks: 16,        // total clicks
  listen: 4,         // first clicks are only for finding the beat; taps on them are ignored
  intervalMs: 750,   // 80 bpm: lags up to ~350 ms still pair a tap with the right click
  minTaps: 6,        // fewer usable taps than this = no result
  maxSpreadMs: 40,   // taps more uneven than this = ask to try again
  rangeMs: [-150, 350],
};

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Book the clicks on the audio clock. Returns each click's time in performance.now() milliseconds,
 * using the same audio-clock to page-clock mapping the game uses, so the measured lag fits the game.
 */
export function scheduleClicks(piano, now = () => performance.now(), cfg = CALIB) {
  const ctxNow = piano.ctx.currentTime, perfNow = now();
  const startIn = 0.6;
  const times = [];
  for (let i = 0; i < cfg.clicks; i++) {
    const dt = startIn + (i * cfg.intervalMs) / 1000;
    piano.click(i % 4 === 0, ctxNow + dt);
    times.push(perfNow + dt * 1000);
  }
  return times;
}

/**
 * Lag from click and tap times (ms, same clock). Each tap pairs with its nearest click; one tap per click;
 * stray taps (more than 3 typical deviations from the middle) are dropped.
 * Returns {ok, offset, spread, n, reason}.
 */
export function estimateOffset(clickTimes, tapTimes, cfg = CALIB) {
  const half = cfg.intervalMs / 2;
  const byClick = new Map();
  for (const tap of tapTimes) {
    let best = -1;
    for (let i = 0; i < clickTimes.length; i++)
      if (best < 0 || Math.abs(tap - clickTimes[i]) < Math.abs(tap - clickTimes[best])) best = i;
    if (best < 0) continue;
    const d = tap - clickTimes[best];
    if (Math.abs(d) >= half) continue;
    if (!byClick.has(best) || Math.abs(d) < Math.abs(byClick.get(best))) byClick.set(best, d);
  }
  const diffs = [...byClick.values()];
  if (diffs.length < cfg.minTaps)
    return { ok: false, n: diffs.length, reason: `Only ${diffs.length} taps lined up with the clicks; at least ${cfg.minTaps} are needed.` };
  const mid = median(diffs);
  const mad = median(diffs.map((d) => Math.abs(d - mid)));
  const kept = diffs.filter((d) => Math.abs(d - mid) <= Math.max(3 * mad, 25));
  const [lo, hi] = cfg.rangeMs;
  const offset = Math.round(Math.min(hi, Math.max(lo, median(kept))));
  const spread = Math.round(median(kept.map((d) => Math.abs(d - offset))));
  if (kept.length < cfg.minTaps)
    return { ok: false, offset, spread, n: kept.length, reason: "Too many taps were far off the beat. Try again." };
  if (spread > cfg.maxSpreadMs)
    return { ok: false, offset, spread, n: kept.length, reason: `Taps were uneven (±${spread} ms). Try again and keep a steady pulse.` };
  return { ok: true, offset, spread, n: kept.length, reason: "" };
}
