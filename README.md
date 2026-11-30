# NOVA

**N**otes **O**n **V**ertical **A**rrival

Notes fall like starlight and you catch them as they land. A *nova* is a star that suddenly flares up: what a song does when you finally play it right.

Falling-chords practice in the browser: play songs with one key, chord lanes, or real piano chords, plus Synthesia-style practice from any MIDI file.

Static site, no build step: plain HTML, CSS and ES modules.

## Deploy to Vercel (pick one)

**Drag and drop:** go to vercel.com/new, choose "Deploy" for a plain project, drag this folder in. Framework: **Other**. Leave the build and output settings empty.

**CLI:**
```bash
npm i -g vercel
cd nova
vercel --prod
```
When asked, choose "Other" and keep the defaults.

**From GitHub (best for frequent updates):** push this folder to a repo, then import it at vercel.com/new. Every push redeploys automatically.

## Run locally

```bash
python3 -m http.server 8000   # then open http://localhost:8000
```
(Opening index.html directly won't work: ES modules need a server.)

## Project layout

| File | What it does |
|---|---|
| `index.html`, `style.css` | Page and layout |
| `js/main.js` | Wiring: views, keyboard and MIDI input, editor, saving |
| `js/engine.js` | Game engine (no drawing): song clock, wait mode, sound scheduling, grading, section loops |
| `js/game.js` | Drawing the falling blocks, keyboard and score on top of the engine |
| `js/drill.js` | Learn tab logic: levels, lessons, correct note spelling, real-piano shapes and fingering, question rounds |
| `js/drillview.js` | Learn tab screen: chord drill and ear training |
| `js/calibrate.js` | Lag calibration: click times and the lag estimate from your taps |
| `js/audio.js` | Piano sound (Salamander samples, preloaded for low lag) |
| `js/theory.js` | Chord parsing and matching, song text format |
| `js/songs.js` | Built-in songs (chords only) |
| `js/midifile.js` | MIDI file reader |
| `js/keys.js` | Keyboard mapping and on-screen piano |

## Learn (chord drill and ear training)

For learning the theory on a computer keyboard, the same way it works on a real piano.

- **Play the chord:** see a chord name, play it (any order or octave counts). Play the wrong one and it tells you which chord you're playing. "Show me how" lights up the keys with right-hand finger numbers (1 thumb … 5 little finger).
- **Name the sound:** hear a chord, pick its type (major, minor, …). Hear it again, note by note, or compare it with your answer.
- **7 chord levels and 5 ear levels**, each with a short plain-English lesson. Rounds of 10; misses come back a few questions later; 80% passes a level.
- **Real-piano accuracy:** keys use real proportions and black-key positions, white keys show note names and middle C, chords are shown in root position near middle C (the way teachers show them), and notes are spelled correctly for each chord (Eb minor = Eb Gb Bb, C# major = C# E# G#).

## Practice tools

- **Lag calibration** (click "Lag" at the top right): tap along to 16 clicks. Sounds then start that much early, so you hear each beat as its block reaches the line, and taps are graded fairly. Re-run it when you change headphones, speakers or keyboard. Before you calibrate, the app uses the lag the browser reports.
- **Section loop** (Loop menu): repeat one `[Section]` with a one-bar count-in. Tick **Speed up** to add 5% after every clean pass (no OK, miss or wrong) up to 100%.
- **Grading** uses real time, so slowing a song down doesn't loosen it. Easy and Lanes: Perfect within 60 ms, Good within 140 ms, otherwise OK. Real chords: 120 ms and 250 ms.

## Adding songs

Use **My Songs** in the app (saved in your browser), or add an entry to `js/songs.js` to make it built-in for everyone.

```
title: My song
artist: Someone
bpm: 80
beats: 4
recording: 2        # optional: semitones to match the original recording
[Verse]
C G Am F            # each chord = 1 bar
C:2 G:2 F*2 -       # :n beats, *n bars, - = rest
```

## Tests

```bash
npm test
```
Covers chord theory, the song format, the MIDI reader, the game engine (timing grades, wait mode, lag, loops) and lag calibration. Needs Node 21 or later.

Piano samples: Salamander Grand Piano by Alexander Holm, CC-BY 3.0, loaded from tonejs.github.io.
