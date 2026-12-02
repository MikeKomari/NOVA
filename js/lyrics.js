// Paste plain lyrics into a song: spreads the sung lines over the chord lines, so nobody has to
// write the "> ..." lyric format by hand. Pure text in, text out (tested in Node).

const META = /^(title|artist|bpm|beats|note|recording)\s*:/i;
const SECTION = /^\[(.+)\]$/;
// Sections with no singing.
const INSTRUMENTAL = /intro|interlude|outro|instrumental|inst\b|solo|break/i;

/** Lyrics text to stanzas (blank lines separate them; "[Chorus]"-style headers also start a new one). */
function stanzas(lyrics) {
  const out = [[]];
  for (const raw of lyrics.split(/\r?\n/)) {
    const line = raw.trim().replace(/\|/g, "/"); // "|" means something else in the song format
    if (!line || SECTION.test(line)) { if (out[out.length - 1].length) out.push([]); continue; }
    out[out.length - 1].push(line);
  }
  return out.filter((s) => s.length);
}

/** Spread `lines` over `slots` chord lines in order: one each, empty slots spread out, or extra lines joined. */
function spread(lines, slots) {
  const out = new Array(slots).fill(null);
  if (!slots || !lines.length) return out;
  if (lines.length <= slots) {
    lines.forEach((l, i) => { out[Math.floor((i * slots) / lines.length)] = l; });
  } else {
    for (let s = 0; s < slots; s++) {
      const a = Math.floor((s * lines.length) / slots), b = Math.floor(((s + 1) * lines.length) / slots);
      out[s] = lines.slice(a, b).join("  ");
    }
  }
  return out;
}

/**
 * Put `lyrics` (plain text) into `songText`. Existing lyric lines are replaced.
 * If the lyrics have one stanza per sung section, each stanza goes into its own section;
 * otherwise all lines are spread over all sung chord lines.
 * Returns {text, sungLines, lyricLines, joined, empty}.
 */
export function mergeLyrics(songText, lyrics) {
  const src = songText.split(/\r?\n/).filter((l) => !l.trim().startsWith(">"));
  // Sung chord lines, grouped by section.
  const sections = [];
  let current = { name: "", lines: [] };
  sections.push(current);
  src.forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#") || META.test(line)) return;
    const sec = line.match(SECTION);
    if (sec) { current = { name: sec[1], lines: [] }; sections.push(current); return; }
    if (!INSTRUMENTAL.test(current.name)) current.lines.push(i);
  });
  const sung = sections.filter((s) => s.lines.length);
  const st = stanzas(lyrics);
  const all = st.flat();
  const place = new Map(); // source line index -> lyric
  let joined = 0;
  const assign = (slots, lines) => {
    if (lines.length > slots.length) joined += lines.length - slots.length;
    spread(lines, slots.length).forEach((l, k) => { if (l) place.set(slots[k], l); });
  };
  if (st.length > 1 && st.length === sung.length) sung.forEach((s, i) => assign(s.lines, st[i]));
  else assign(sung.flatMap((s) => s.lines), all);

  const out = [];
  src.forEach((l, i) => { out.push(l); if (place.has(i)) out.push(`> ${place.get(i)}`); });
  const slots = sung.reduce((a, s) => a + s.lines.length, 0);
  return { text: out.join("\n"), sungLines: slots, lyricLines: all.length, joined, empty: slots - place.size };
}
