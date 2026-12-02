import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeLyrics } from "../js/lyrics.js";
import { parseSong } from "../js/theory.js";

const SONG = `title: T
bpm: 60
[Intro]
C G
[Verse]
C G
Am F
[Chorus]
F G
C C`;

const lyricOf = (text) => parseSong(text).lyrics.map((l) => l.words.map((w) => w.text).join(" "));

test("one line per sung chord line, intro left alone", () => {
  const r = mergeLyrics(SONG, "one\ntwo\nthree\nfour");
  assert.deepEqual(lyricOf(r.text), ["one", "two", "three", "four"]);
  assert.ok(r.text.includes("[Intro]\nC G\n[Verse]")); // nothing under the intro
  assert.equal(r.joined, 0);
  assert.equal(r.empty, 0);
});

test("stanzas go to their own sections", () => {
  const r = mergeLyrics(SONG, "[Verse]\nv1\n\n[Chorus]\nc1\nc2");
  const s = parseSong(r.text);
  assert.deepEqual(s.lyrics.map((l) => l.section), ["Verse", "Chorus", "Chorus"]);
  assert.equal(r.empty, 1);
});

test("more lyric lines than chord lines get joined, fewer get spread out", () => {
  const more = mergeLyrics(SONG, "a\nb\nc\nd\ne\nf");
  assert.equal(parseSong(more.text).lyrics.length, 4);
  assert.equal(more.joined, 2);
  assert.ok(lyricOf(more.text).join(" ").split(" ").length === 6); // no words lost
  const fewer = mergeLyrics(SONG, "a\nb");
  assert.equal(parseSong(fewer.text).lyrics.length, 2);
  assert.equal(fewer.empty, 2);
});

test("old lyrics are replaced, pipes and mixed scripts are safe", () => {
  const once = mergeLyrics(SONG, "x\ny\nz\nw").text;
  const twice = mergeLyrics(once, "あいう flavor | え\nb\nc\nd");
  const s = parseSong(twice.text);
  assert.equal(s.lyrics.length, 4);
  assert.deepEqual(s.lyrics[0].words.map((w) => w.text), ["あ", "い", "う", "flavor", "/", "え"]);
});
