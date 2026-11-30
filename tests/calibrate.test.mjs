import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateOffset, scheduleClicks, CALIB } from "../js/calibrate.js";

const clicks = Array.from({ length: 12 }, (_, i) => 1000 + i * CALIB.intervalMs);
const jitter = [3, -4, 5, -2, 0, 4, -5, 2, -3, 1, 0, -1];

test("steady taps give their typical lag", () => {
  const r = estimateOffset(clicks, clicks.map((c, i) => c + 120 + jitter[i]));
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.offset - 120) <= 2, String(r.offset));
  assert.ok(r.spread <= 5);
});

test("a stray tap is ignored", () => {
  const taps = clicks.map((c, i) => c + 80 + jitter[i]);
  taps.push(clicks[5] + 300);                          // extra, way off
  taps[3] = clicks[3] - 250;                           // one bad tap
  const r = estimateOffset(clicks, taps);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.offset - 80) <= 3, String(r.offset));
});

test("early tappers get a negative lag", () => {
  const r = estimateOffset(clicks, clicks.map((c, i) => c - 30 + jitter[i]));
  assert.ok(r.ok && Math.abs(r.offset + 30) <= 3);
});

test("too few taps: no result", () => {
  const r = estimateOffset(clicks, clicks.slice(0, 4).map((c) => c + 100));
  assert.equal(r.ok, false);
  assert.match(r.reason, /Only 4 taps/);
});

test("uneven taps: asks to try again", () => {
  const wild = [0, 90, -60, 120, -80, 40, 150, -100, 60, -40, 110, 10];
  const r = estimateOffset(clicks, clicks.map((c, i) => c + 100 + wild[i]));
  assert.equal(r.ok, false);
});

test("clicks are booked on the audio clock and reported on the page clock", () => {
  const booked = [];
  const piano = { ctx: { currentTime: 10 }, click: (a, t) => booked.push(t) };
  const times = scheduleClicks(piano, () => 5000);
  assert.equal(times.length, CALIB.clicks);
  assert.ok(Math.abs((times[1] - times[0]) - CALIB.intervalMs) < 1e-6);
  assert.ok(Math.abs((booked[0] - 10) * 1000 - (times[0] - 5000)) < 1e-6, "same offset from 'now' on both clocks");
});
