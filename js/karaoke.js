// Karaoke without drawing or the mic: piano backing patterns, the song's key, lyric timing and the player clock.
// No DOM here and the audio clock is injected, so all of it runs (and is tested) in Node.

export const STYLES = {
  pad: "Soft chords",
  ballad: "Ballad (bass + soft beats)",
  arpeggio: "Arpeggio (broken chords)",
};

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/**
 * Piano backing for a parsed (already transposed) song, as notes {start, dur, note, vel} in seconds.
 * Rests ("-") stay silent. Notes ring to the end of their chord, like a held sustain pedal.
 */
export function accompaniment(song, style = "pad") {
  const spb = 60 / song.bpm;
  const out = [];
  const add = (startBeat, endBeat, note, vel) =>
    out.push({ start: startBeat * spb, dur: Math.max(0.05, (endBeat - startBeat) * spb), note, vel });

  for (const e of song.events) {
    if (!e.chord) continue;
    const end = e.t + e.beats;
    const [bass, ...upper] = e.chord.voicing(style === "arpeggio" ? 57 : 60);
    if (style === "pad") {
      // Re-strike every bar so long chords don't fade to nothing.
      for (let b = e.t; b < end - 1e-9; b += song.beats) {
        const stop = Math.min(end, b + song.beats);
        add(b, stop, bass, 62);
        upper.forEach((n) => add(b, stop, n, 50));
      }
    } else if (style === "ballad") {
      for (let b = e.t; b < end - 1e-9; b += 1) {
        const onDownbeat = Math.abs((b % song.beats)) < 1e-9 || b === e.t;
        if (onDownbeat) add(b, Math.min(end, b + song.beats), bass, 66);
        upper.forEach((n) => add(b, Math.min(end, b + 1), n, onDownbeat ? 50 : 40));
      }
    } else {
      // Arpeggio in eighth notes: bass on the bar, then up and down the chord (1 5 8 10 8 5 8 10).
      const sorted = [...upper].sort((a, b) => a - b);
      const up = [bass, sorted[0], sorted[1] ?? sorted[0] + 7, sorted[2] ?? sorted[0] + 12];
      const WALK = [1, 2, 3, 2];
      for (let b = e.t; b < end - 1e-9; b += 0.5) {
        const k = Math.round((((b - e.t) % song.beats) + song.beats) % song.beats * 2);
        const idx = k === 0 ? 0 : WALK[(k - 1) % WALK.length];
        add(b, Math.min(end, b + 2), up[idx], idx === 0 ? 64 : 48);
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Most likely major key (and its relative minor) from the chords, weighted by how long each is held. */
export function guessScale(song) {
  const weight = new Array(12).fill(0);
  for (const e of song.events) if (e.chord) for (const pc of e.chord.pcs) weight[pc] += e.beats;
  let best = 0, bestScore = -1;
  for (let k = 0; k < 12; k++) {
    const score = MAJOR.reduce((s, iv) => s + weight[(k + iv) % 12], 0);
    // Ties go to the key of the first chord (songs usually start on the home chord).
    const first = song.events.find((e) => e.chord)?.chord.root;
    if (score > bestScore || (score === bestScore && k === first)) { best = k; bestScore = score; }
  }
  return { tonic: best, pcs: MAJOR.map((iv) => (best + iv) % 12) };
}

/** Lyric lines and their syllables in seconds. */
export function lyricLines(song) {
  const spb = 60 / song.bpm;
  return song.lyrics.map((l) => ({
    t: l.t * spb, end: (l.t + l.beats) * spb, section: l.section,
    words: l.words.map((w) => ({ text: w.text, space: w.space, t: w.t * spb, end: (w.t + w.beats) * spb })),
  }));
}

/**
 * Which lyric line to show at song time `pos`: the last line that starts within `lead` seconds,
 * so the next line appears a moment before it's sung. -1 = before the first line.
 */
export function lineIndexAt(lines, pos, lead = 0.8) {
  let idx = -1;
  for (let i = 0; i < lines.length; i++) if (lines[i].t - lead <= pos) idx = i;
  return idx;
}

/** How much of a syllable is sung at `pos`, 0..1 (drives the colour wipe). */
export function fillOf(word, pos) {
  if (pos <= word.t) return 0;
  if (pos >= word.end) return 1;
  return (pos - word.t) / (word.end - word.t);
}

/** Chord sounding at song time `pos` (seconds), or null. */
export function chordAt(song, pos) {
  const beat = pos / (60 / song.bpm);
  for (const e of song.events) if (beat >= e.t - 1e-9 && beat < e.t + e.beats) return e.chord;
  return null;
}

const LOOKAHEAD = 0.15; // seconds of sound booked ahead on the audio clock

/**
 * The karaoke clock runs on the audio clock (ctx.currentTime), so the piano, the recording and the
 * lyrics all share one time base. Song time 0 = the first chord; a count-in bar comes before it.
 * sink: {ctx:{currentTime}, note(note, vel, when, dur) -> handle with stop(when), click(accent, when)}
 */
export class KaraokePlayer {
  constructor(sink) {
    this.sink = sink;
    this.song = null;
    this.style = "pad";
    this.metronome = false;   // clicks through the whole song (the count-in always clicks)
    this.running = false;
    this.pausedPos = 0;
    this.onFinish = null;
    this.handles = [];
  }

  load(song, style = this.style) {
    this.stop();
    this.song = song;
    this.style = style;
    this.spb = 60 / song.bpm;
    this.notes = accompaniment(song, style);
    this.lines = lyricLines(song);
    this.end = song.totalBeats * this.spb;
    this.pausedPos = -this.countIn;
  }

  setStyle(style) {
    if (!this.song) return;
    const was = this.running, p = this.pos;
    if (was) this.pause();
    this.style = style;
    this.notes = accompaniment(this.song, style);
    this.pausedPos = p;
    if (was) this.play();
  }

  get countIn() { return this.song ? this.song.beats * this.spb : 0; }

  get pos() {
    return this.running ? this.startPos + (this.sink.ctx.currentTime - this.t0) : this.pausedPos;
  }

  /** Song time of an audio-clock time (seconds), while playing. */
  songTimeAt(ctxTime) { return this.startPos + (ctxTime - this.t0); }
  /** Audio-clock time of a song time, while playing. */
  ctxTimeAt(songTime) { return this.t0 + (songTime - this.startPos); }

  get finished() { return !this.running && this.pausedPos >= this.end; }

  play() {
    if (!this.song || this.running) return;
    if (this.pausedPos >= this.end) this.pausedPos = -this.countIn;
    this.startPos = this.pausedPos;
    this.t0 = this.sink.ctx.currentTime + 0.05; // a little margin so the first note isn't late
    this.nextNote = this.notes.findIndex((n) => n.start >= this.startPos - 1e-9);
    if (this.nextNote < 0) this.nextNote = this.notes.length;
    this.nextBeat = Math.ceil(this.startPos / this.spb - 1e-9);
    this.running = true;
    this.tick();
  }

  pause() {
    if (!this.running) return;
    this.pausedPos = Math.min(this.pos, this.end);
    this.running = false;
    this.silence();
  }

  stop() {
    this.running = false;
    this.silence();
    this.pausedPos = this.song ? -this.countIn : 0;
  }

  /** Jump to song time `p` (keeps playing if it was playing). Restart = seek(-countIn). */
  seek(p) {
    const was = this.running;
    if (was) { this.running = false; this.silence(); }
    this.pausedPos = Math.max(-this.countIn, Math.min(p, this.end));
    if (was) this.play();
  }

  silence() {
    const t = this.sink.ctx.currentTime;
    for (const h of this.handles) h?.stop?.(t);
    this.handles = [];
  }

  /** Call every frame: books the next sounds and notices the end of the song. */
  tick() {
    if (!this.running) return;
    const now = this.pos;
    const horizon = now + LOOKAHEAD;
    const ctxNow = this.sink.ctx.currentTime;
    this.handles = this.handles.filter((h) => !h || h.endsAt === undefined || h.endsAt > ctxNow);
    while (this.nextNote < this.notes.length && this.notes[this.nextNote].start < horizon) {
      const n = this.notes[this.nextNote++];
      if (n.start < now - 0.05) continue; // too late to play on time
      this.handles.push(this.sink.note(n.note, n.vel, this.ctxTimeAt(n.start), n.dur));
    }
    while (this.nextBeat * this.spb < horizon) {
      const bt = this.nextBeat * this.spb;
      const inCountIn = bt < -1e-9;
      if ((inCountIn || this.metronome) && bt < this.end - 1e-9 && bt >= now - 0.05) {
        const beatInBar = ((this.nextBeat % this.song.beats) + this.song.beats) % this.song.beats;
        this.sink.click(beatInBar === 0, this.ctxTimeAt(bt));
      }
      this.nextBeat++;
    }
    if (now >= this.end + 1.5) {
      this.running = false;
      this.pausedPos = this.end;
      this.onFinish?.();
    }
  }
}
