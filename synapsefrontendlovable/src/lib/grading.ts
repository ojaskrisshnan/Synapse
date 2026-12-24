import type { Question } from "@/demo/data";

// Demo mode has no server, so it grades with a copy of apps/api/app/curriculum/text_match.py.

const SAME_SYMBOL: Record<string, string> = {
  "×": "*",
  "÷": "/",
  "⁄": "/",
  "≤": "<=",
  "≥": ">=",
};
const LETTER = "[^\\s\\d!-/:-@\\[-`{-~]"; // of any script: not a space, a digit or an ASCII symbol

/** Punctuation that only joins or ends words, so leaving it out does not change the answer. */
const PROSE = new RegExp(
  [
    `(?<=${LETTER}{2})[-/](?=${LETTER})|(?<=${LETTER})[-/](?=${LETTER}{2})`, // breadth-first, but not x-y
    "\\.(?!\\d)|:(?!\\d)|(?<!\\d):", // but not 1.5 or 3:1
    `'(?=(?:s|t|re|ll|ve|d|m)(?!${LETTER}))|(?<=s)'(?!${LETTER})`, // Dijkstra's, but not A'B
    `(?<=${LETTER})\\^(?=\\d)`, // n^2 is often typed n2, but 2^n is not 2n
  ].join("|"),
  "gu",
);

export function normalizeText(text: string): string {
  return text
    .replace(/[⁰¹²³⁴-⁹⁺⁻ⁿⁱ]+/g, "^$&")
    .normalize("NFKC")
    .replace(/[‐‑‒–—−]/g, "-")
    .replace(/[‘’′]/g, "'")
    .replace(/[×÷⁄≤≥]/g, (ch) => SAME_SYMBOL[ch] ?? ch)
    .toLowerCase()
    .replace(PROSE, "")
    .replace(/\(([^()+*/^=<>|!&'-]*)\)/g, "$1") // (DNS), but not 2(n+1)
    .replace(/[^\p{L}\p{M}\p{N}\p{Sm}\-*/#&!.:^'()]/gu, "");
}

/** A chosen option must match exactly. A typed answer may differ in case, spacing and punctuation. */
export function isCorrectAnswer(question: Question, answer = ""): boolean {
  const expected = question.answer?.trim();
  const given = answer.trim();
  if (!expected || !given) return false;
  if (given === expected) return true;
  if (question.options?.some((o) => o.trim() === expected)) return false;
  const key = normalizeText(expected);
  return key !== "" && normalizeText(given) === key;
}
