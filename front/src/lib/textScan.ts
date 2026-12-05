// Small text scans written without regular expressions that can backtrack (Sonar S8786): each one reads the text once.

const blank = (c: string | undefined) => c !== undefined && c.trim() === "";

/** `s` without its trailing `ch`, however many (a URL's final slashes) */
export function trimEndChar(s: string, ch: string): string {
  let end = s.length;
  while (end > 0 && s[end - 1] === ch) end--;
  return s.slice(0, end);
}

/** The first word of `s` (up to a blank) and the rest, its leading blanks dropped */
export function firstWord(s: string): [string, string] {
  let i = 0;
  while (i < s.length && !blank(s[i])) i++;
  return [s.slice(0, i), s.slice(i).trimStart()];
}

/** The `n` first words of `s`, where the last of them ends and the text after it; null when `s` has fewer words or nothing follows them */
export function leadWords(s: string, n: number): { words: string[]; end: number; rest: string } | null {
  const words: string[] = [];
  let i = 0;
  while (words.length < n) {
    while (blank(s[i])) i++;
    const start = i;
    while (i < s.length && !blank(s[i])) i++;
    if (i === start) return null;
    words.push(s.slice(start, i));
  }
  const rest = s.slice(i).trimStart();
  return rest ? { words, end: i, rest } : null;
}

/** Length of the inline Markdown token that starts at `i` (**bold**, `code`, [text](https://…)), 0 when none starts there */
export function inlineTokenAt(t: string, i: number): number {
  if (t.startsWith("**", i)) {
    const e = t.indexOf("*", i + 2);
    return e > i + 2 && t[e + 1] === "*" ? e + 2 - i : 0;
  }
  if (t[i] === "`") {
    const e = t.indexOf("`", i + 1);
    return e > i + 1 ? e + 1 - i : 0;
  }
  if (t[i] !== "[") return 0;
  const close = t.indexOf("]", i + 1);
  if (close <= i + 1) return 0;
  const scheme = ["(https://", "(http://"].find((p) => t.startsWith(p, close + 1));
  if (!scheme) return 0;
  const from = close + 1 + scheme.length, end = t.indexOf(")", from);
  return end > from && !/\s/.test(t.slice(from, end)) ? end + 1 - i : 0;
}

/** `text` cut into plain runs and inline Markdown tokens, in order, empty runs left out */
export function inlineParts(text: string): string[] {
  const out: string[] = [];
  let plain = 0, i = 0;
  while (i < text.length) {
    const n = inlineTokenAt(text, i);
    if (n === 0) { i++; continue; }
    if (i > plain) out.push(text.slice(plain, i));
    out.push(text.slice(i, i + n));
    i += n;
    plain = i;
  }
  if (plain < text.length) out.push(text.slice(plain));
  return out;
}

/** `s` without a final « (…) » and the blanks before it (« v0.9.3 (2026-10-11) » gives « v0.9.3 »); unchanged when it does not end with « ) » */
export function dropTrailingParens(s: string): string {
  const t = s.trimEnd(), open = t.indexOf("(");
  return t.endsWith(")") && open >= 0 ? t.slice(0, open).trimEnd() : s;
}

/** `s` with each of the marks (« (TM) », « (R) », any case) and the blanks just before it taken out */
export function dropMarks(s: string, marks: string[]): string {
  const low = s.toLowerCase(), keys = marks.map((m) => m.toLowerCase());
  let out = "", from = 0;
  for (let i = 0; i < s.length; i++) {
    const k = keys.find((m) => low.startsWith(m, i));
    if (!k) continue;
    out += s.slice(from, i).trimEnd();
    i += k.length - 1;
    from = i + 1;
  }
  return out + s.slice(from);
}
