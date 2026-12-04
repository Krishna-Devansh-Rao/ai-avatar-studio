import type { Lang } from "./types";

const WPM: Record<Lang, number> = { en: 150, hi: 125, hinglish: 135 };
export const MAX_SCRIPT_CHARS = 5000;

export function wordCount(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Rough spoken duration in seconds. */
export function estimateDuration(text: string, lang: Lang, speed = 1) {
  const words = wordCount(text);
  const pauses = (text.match(/[.!?।]/g) ?? []).length * 0.35;
  return Math.round(((words / WPM[lang]) * 60) / speed + pauses);
}

export function validateScript(text: string, lang: Lang): string[] {
  const issues: string[] = [];
  const t = text.trim();
  if (!t) issues.push("Script is empty.");
  if (t.length > MAX_SCRIPT_CHARS) issues.push(`Script is longer than ${MAX_SCRIPT_CHARS} characters. Split it into parts.`);
  if (wordCount(t) < 3 && t) issues.push("Script is too short (at least 3 words).");
  const hasDevanagari = /[ऀ-ॿ]/.test(t);
  if (lang === "hi" && !hasDevanagari) issues.push("Hindi is selected but the script has no Devanagari text. Choose Hinglish for Roman-script Hindi.");
  if (lang === "en" && hasDevanagari) issues.push("English is selected but the script contains Devanagari. Choose Hindi or Hinglish.");
  if (/https?:\/\//.test(t)) issues.push("Script contains URLs; they will be read aloud letter by letter.");
  return issues;
}

const STOP = new Set(
  "a an the and or but if then so to of in on at for with from by is are was were be been being it this that these those i you he she we they my your our their me him her us them as not no yes do does did have has had will would can could should may might just very really about into over under more most some any all each every what which who whom how why when where hai ka ki ke ko se mein aur ye wo hum tum aap main kya nahi bhi toh jo".split(" "),
);

/** Script-based B-roll suggestions: top keywords per sentence. Never auto-inserted. */
export function suggestBrollKeywords(text: string, lang: Lang, estimatedSeconds: number) {
  const sentences = text.split(/(?<=[.!?।])\s+/).map((s) => s.trim()).filter(Boolean);
  const totalWords = Math.max(1, wordCount(text));
  let cursor = 0;
  return sentences
    .map((s) => {
      const words = s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 3 && !STOP.has(w));
      const counts = new Map<string, number>();
      words.forEach((w) => counts.set(w, (counts.get(w) ?? 0) + 1));
      const keyword = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0]?.[0];
      const start = (cursor / totalWords) * estimatedSeconds;
      cursor += wordCount(s);
      const dur = (wordCount(s) / totalWords) * estimatedSeconds;
      return keyword ? { sentence: s, keyword, start_sec: Math.round(start * 10) / 10, duration_sec: Math.max(2, Math.min(6, Math.round(dur))) } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null && lang !== undefined);
}
