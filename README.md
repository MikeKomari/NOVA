# NOVA

**N**otes **O**n **V**ertical **A**rrival

Notes fall like starlight and you catch them as they land. A *nova* is a star that suddenly flares up: what a song does when you finally play it right.

Falling-chords practice in the browser: play songs with one key, chord lanes, or real piano chords, plus Synthesia-style practice from any MIDI file.

Static site, no build step: plain HTML, CSS and ES modules.

## How to run

You only need Python 3 (already on Linux, macOS and WSL) and Chrome or Edge.

1. Start a local server in this folder:
   ```bash
   cd ~/work/nova
   python3 -m http.server 8000
   ```
   Leave that terminal open. Stop the server with **Ctrl+C**.
2. Open **http://localhost:8000** in Chrome or Edge. On WSL, open it in your Windows browser: `localhost` reaches WSL automatically.
3. Click **Start** and wait for the piano to load.
4. For karaoke, go to the **Sing** tab, click **Turn on mic**, and allow the mic when the browser asks.

Good to know:
- **Use `localhost`, not your computer's IP address, and not the file directly.** Opening `index.html` by double-clicking won't work (ES modules need a server). The mic only works on `localhost` or `https`.
- **Port 8000 busy?** Use another one, like `python3 -m http.server 8080`, then open `http://localhost:8080`.
- **After you edit code,** reload the page (Ctrl+Shift+R forces fresh files).
- **Your songs, settings and scores** are saved in this browser. Another browser or another port starts empty.
- **Run the tests** with `npm test` (needs Node 21 or later).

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
| `js/karaoke.js` | Sing tab logic (no drawing): piano backing styles, key guess, lyric timing, karaoke clock |
| `js/singview.js` | Sing tab screen: lyrics, mixer, recording and takes |
| `js/voice.js` | Mic, voice effects, monitoring, recording, clap test and the WAV cover mix |
| `js/voice-worklet.js` | Audio-thread processors: autotune (pitch detect + shift) and the mic recorder |
| `js/lyrics.js` | "Paste lyrics": spreads plain lyric lines over a song's sung chord lines |
| `js/pitch.js` | Voice maths: pitch detection, scale snapping, clap detection, reverb tail, WAV encoding |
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

## Sing (karaoke and covers)

Sing over a soft piano backing with scrolling lyrics, and record a cover.

- **Lyrics** come from the song text: a line starting with `>` under a chord line (see below). Songs without lyrics still play, showing the chords.
- **Adding lyrics the easy way:** in **My Songs**, open the song (or "make an editable copy" of a built-in), open **Paste lyrics**, paste the plain words (one sung line per line) and click **Add lyrics to the song**, then **Save**. Intro, interlude and outro sections stay instrumental. Blank lines or `[Verse]` / `[Chorus]` headers between parts put each part in its own section. Fine-tune timing by ear afterwards.
- **Piano styles:** soft chords, ballad, or arpeggio. **Key −/+** moves the song to fit your voice.
- **Mic:** echo cancelling, noise suppression and auto volume are switched off (they ruin singing), so **wear headphones**. "Hear myself" plays your voice back with effects; wired headphones only (Bluetooth adds a noticeable echo). AirPods' mic drops to phone-call quality: use the laptop mic.
- **Effects:** reverb (amount), autotune (strength, natural ↔ robotic, snaps to the song's key guessed from the chords, or any semitone). Autotune adds about 18 ms when hearing yourself.
- **Record cover:** plays from the top with a count-in and records your raw voice. Afterwards, play the take back and change volumes and effects. They apply to **Save as WAV** too. Takes are kept only until you leave or reload the page.
- **Vocal delay:** how late the recorded voice arrives. Run **Measure (clap test)** once per mic and headphones so covers line up with the piano; nudge it with − / +.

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
> Hel_lo | world | | again    # optional lyrics for the line above: one part per chord, or one for the line
```
`_` splits a word into syllables for the colour wipe (`Hel_lo`), an empty part leaves that chord without words, and Chinese/Japanese/Korean text gets one slot per character.

## Tests

```bash
npm test
```
Covers chord theory, the song format, the MIDI reader, the game engine (timing grades, wait mode, lag, loops) and lag calibration. Needs Node 21 or later.

Piano samples: Salamander Grand Piano by Alexander Holm, CC-BY 3.0, loaded from tonejs.github.io.
