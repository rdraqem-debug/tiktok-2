/**
 * PDFKit already lays a string out right-to-left (the first word lands at the
 * right edge) and shapes Arabic joins correctly. What it does not do is bidi run
 * reordering: inside a mixed line, "الفترة 2026-11-19" keeps the date where it
 * was typed rather than where it belongs. Splitting a line into single-direction
 * words, painting them in logical order from the right, and putting the spaces
 * back explicitly fixes that without touching the shaper.
 */

export interface BidiRun {
  text: string;
  rtl: boolean;
  /** True when the source text had whitespace before this word. */
  spaceBefore: boolean;
}

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN = /[A-Za-z0-9\u00C0-\u024F]/;

export function isArabicChar(char: string): boolean {
  return ARABIC.test(char);
}

export function hasArabic(text: string): boolean {
  return ARABIC.test(text);
}

const MIRROR: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
};

/** Brackets point the other way inside a right-to-left word. */
export function mirrorBrackets(text: string): string {
  return [...text].map((char) => MIRROR[char] ?? char).join('');
}

/**
 * One run per word. Whitespace is dropped from the runs and remembered as
 * `spaceBefore`, because the painter has to place the gap itself: a space inside
 * an Arabic run does not survive PDFKit's own layout.
 */
export function splitBidiRuns(text: string): BidiRun[] {
  const runs: BidiRun[] = [];
  let spaceBefore = false;
  for (const token of text.split(/(\s+)/)) {
    if (token.length === 0) continue;
    if (/^\s+$/.test(token)) {
      spaceBefore = true;
      continue;
    }
    const rtl = ARABIC.test(token) ? true : LATIN.test(token) ? false : (runs[runs.length - 1]?.rtl ?? false);
    runs.push({ text: token, rtl, spaceBefore });
    spaceBefore = false;
  }
  return runs;
}

/**
 * Runs in the order they are painted: first logical word at the right edge,
 * each next one to its left. Brackets are mirrored for the right-to-left ones.
 */
export function visualRuns(text: string): BidiRun[] {
  return splitBidiRuns(text).map((run) => (run.rtl ? { ...run, text: mirrorBrackets(run.text) } : run));
}
