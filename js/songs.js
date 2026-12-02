// Built-in songs: chords, plus lyrics for the traditional (public domain) ones. No melodies.
// Chords for the pop songs come from community chord sheets; bar lengths are approximate.
// Edit any of them in "My Songs" to match the recording you play along with.

export const BUILTIN = [
  {
    id: "practice-4chord",
    text: `title: Practice: the 4 pop chords
artist: I-V-vi-IV in C
bpm: 76
beats: 4
[Loop]
C G Am F
C G Am F
C G Am F
C G Am F`,
  },
  {
    id: "twinkle",
    text: `title: Twinkle Twinkle Little Star
artist: Traditional
bpm: 96
beats: 4
[A]
C F:2 C:2 F:2 C:2 G:2 C:2
C F:2 C:2 F:2 C:2 G:2 C:2
> Twin_kle, twin_kle | lit_tle | star, | how I | won_der | what you | are
[B]
C:2 F:2 C:2 G:2 C:2 F:2 C:2 G:2
> Up a_bove | the world | so | high, | like a | dia_mond | in the | sky
[A]
C F:2 C:2 F:2 C:2 G:2 C:2
> Twin_kle, twin_kle | lit_tle | star, | how I | won_der | what you | are`,
  },
  {
    id: "amazing-grace",
    text: `title: Amazing Grace
artist: Traditional (3/4 time)
bpm: 84
beats: 3
[Verse]
G G C G
> A_ma_zing | grace, how | sweet the | sound
G G D D
> that saved a | wretch like | me |
G G C G
> I once was | lost, but | now am | found,
G D G G
> was blind, but | now I | see | `,
  },
  {
    id: "yueliang",
    text: `title: 月亮代表我的心
artist: Teresa Teng
recording: 1
bpm: 72
beats: 4
note: Chords from community chord sheets; bar lengths approximate.
[Intro]
C Am F G
[Verse 1]
C Em F C
Am F Dm G
[Verse 2]
C Em F C
Am F Dm:2 G:2 C
[Chorus]
C Em F C
C Em F G
[Verse 3]
C Em F C
Am F Dm:2 G:2 C
[Interlude]
C Em F C
Am F Dm:2 G:2 C
[Chorus]
C Em F C
C Em F G
[Verse 3]
C Em F C
Am F Dm:2 G:2 C
[Outro]
Am F Dm:2 G:2 C*2`,
  },
  {
    id: "sisa-rasa",
    text: `title: Sisa Rasa
artist: Mahalini
recording: 6
bpm: 64
beats: 4
note: Chords from community chord sheets; bar lengths approximate.
[Intro]
C Em Dm G
[Verse 1]
C Em Gm:2 A:2 Dm
Fm*2 C:2 Am:2 Dm:2 G:2
[Verse 2]
C Em Gm:2 A:2 Dm
Fm*2 C:2 Am:2 Dm:2 G:2
[Chorus]
C Em Bb:2 A:2 Dm
Fm*2 C:2 Am:2 Dm:2 G:2 C:2 F:1 C:1
[Verse 2]
C Em Gm:2 A:2 Dm
Fm*2 C:2 Am:2 Dm:2 G:2
[Chorus]
C Em Bb:2 A:2 Dm
Fm*2 C:2 Am:2 Dm:2 G:2 C:2 F:1 C:1
[Bridge]
F:2 Em:2 Am:2 Dm:2
G:2 C:2 C:1 Am:1 G:1 Fmaj7:1
Em:2 Cm:2 Abmaj7:2 Gm:2
[Chorus]
C Em Bb:2 A:2 Dm
Fm*2 C:2 Am:2 Dm:2 G:2 C*2`,
  },
  {
    id: "bukan-cinta-biasa",
    text: `title: Bukan Cinta Biasa
artist: Afgan
recording: 2
bpm: 70
beats: 4
note: Chords from community chord sheets; bar lengths approximate. The song changes key twice.
[Intro]
C Am F Fm C
[Verse 1]
C:2 Em:2 F
A Dm
E:2 Am:2 G
F:2 Dm:2 E
[Chorus 1]
A:2 C#:2 F#m
F#:2 Bm:2 D
E:2 D:2 C#m:2 F#m:2
D:2 E:2 G
[Verse 2]
C:2 Em:2 F
A:2 Dm:2 C
Dm:2 E:2 Am:2 G:2
F:2 Em:2 Dm:2 G:2
[Chorus 2]
C:2 E:2 Am
A:2 Dm:2 C
G:2 F:2 Em:2 Am:2
Dm:2 G:2 G
[Interlude]
F:2 Em:2 Am:2 Dm:2 G
Dm:2 E:2 G:2 A:2
[Final chorus (key up)]
D:2 F#:2 Bm
G:2 Em:2 D
A:2 G:2 F#m:2 Bm:2
Em:2 A:2 D*2`,
  },
  {
    id: "first-love",
    text: `title: First Love
artist: Hikaru Utada
recording: 1
bpm: 80
beats: 4
note: Rough draft from partial community chord sheets (played in G; the record is a semitone up). Fix the bars by ear in My Songs.
[Intro]
G:2 Em:2 G:2 C:2 Bm:2 Em:2 D
[Verse]
G:2 Bm:2 Em:2 D:2
C:2 Bm:2 Em:2 D:2
G:2 Bm:2 Em:2 D:2
C:2 Bm:2 C:2 D:2
[Chorus]
G:2 F#m:2 Em:2 C:2
G:2 D:2 C D
G:2 F#m:2 Em:2 C:2
C:2 D:2 G
[Verse]
G:2 Bm:2 Em:2 D:2
C:2 Bm:2 Em:2 D:2
G:2 Bm:2 Em:2 D:2
C:2 Bm:2 C:2 D:2
[Chorus]
G:2 F#m:2 Em:2 C:2
G:2 D:2 C D
G:2 F#m:2 Em:2 C:2
C:2 D:2 G
[Chorus]
G:2 F#m:2 Em:2 C:2
G:2 D:2 C D
G:2 F#m:2 Em:2 C:2
C:2 D:2 G*2`,
  },
  {
    id: "jodoh-pasti-bertemu",
    text: `title: Jodoh Pasti Bertemu
artist: Afgan
bpm: 68
beats: 4
note: Chords from a community chord sheet; bar lengths approximate. Verse 2 moves to F and the last chorus goes up to Eb.
[Intro]
D*2
[Verse 1]
D:2 F#:2 Bm:2 A:2
G:2 A:2 D
G:2 A:2 F#:2 Bm:2
E:2 C:2 G
[Verse 1b]
D:2 F#:2 Bm:2 A:2
G:2 A:2 D
G:2 F#:2 Bm:2 A:2
E:2 G:2 A
[Chorus]
D:2 F#:2 Bm:2 A:2
Em:2 G:2 A
F#:2 Bm:2 A:2 E:2
Em:2 A:2 D:2 Bm:2
Em:2 A:2 D:2 Bb:1 C:1
[Verse 2]
F:2 A:2 Dm:2 C:2
Bb:2 C:2 F
Bb:2 A:2 Dm:2 C:2
G:2 A:2 A
[Chorus]
D:2 F#:2 Bm:2 A:2
Em:2 G:2 A
F#:2 Bm:2 A:2 E:2
Em:2 A:2 D:2 Bm:2
Em:2 A:2 A
[Interlude]
G:2 Em:2 F:2 Bb:2
[Final chorus (key up)]
Eb:2 G:2 Cm:2 Bb:2
Fm:2 Ab:2 Bb
G:2 Cm:2 Bb:2 F:2
Fm:2 Bb:2 Eb:2 Cm:2
Fm:2 Bb:2 Eb*2`,
  },
];
