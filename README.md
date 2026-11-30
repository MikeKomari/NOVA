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
| `js/game.js` | Game engine: song clock, wait mode, scoring, drawing |
| `js/audio.js` | Piano sound (Salamander samples, preloaded for low lag) |
| `js/theory.js` | Chord parsing and matching, song text format |
| `js/songs.js` | Built-in songs (chords only) |
| `js/midifile.js` | MIDI file reader |
| `js/keys.js` | Keyboard mapping and on-screen piano |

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

Piano samples: Salamander Grand Piano by Alexander Holm, CC-BY 3.0, loaded from tonejs.github.io.
