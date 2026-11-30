import type { RedactionMatch } from '../types/cloaknote';

export interface ScrubResult {
  scrubbedText: string;
  matches: RedactionMatch[];
}

interface PatternSpec {
  category: RedactionMatch['category'];
  prefix: string;
  regex: RegExp;
}

const PATTERN_SPECS: PatternSpec[] = [
  {
    category: 'SECRET',
    prefix: 'SECRET',
    regex:
      /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{16,})\b/g,
  },
  {
    category: 'EMAIL',
    prefix: 'EMAIL',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  {
    category: 'SSN_ID',
    prefix: 'ID',
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  {
    category: 'CARD',
    prefix: 'CARD',
    regex: /\b(?:\d{4}[- ]?){3}\d{4}\b/g,
  },
  {
    category: 'CURRENCY',
    prefix: 'AMOUNT',
    regex: /[$€£₹]\s?\d+(?:,\d{2,3})*(?:\.\d+)?(?:\s?[kKmMbB]\b)?/g,
  },
  {
    category: 'PHONE',
    prefix: 'PHONE',
    regex: /(?<!\w)(?:\+?\d{10,15}|(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4})(?!\w)/g,
  },
];

/**
 * Deterministically detects and replaces sensitive values with stable reversible tokens
 * before a cloud request. Pattern detection is best-effort, not an anonymity guarantee.
 */
export function scrubSensitiveData(
  input: string,
  extraEntities: Array<{ original: string; category?: RedactionMatch['category'] }> = [],
): ScrubResult {
  if (!input) {
    return { scrubbedText: '', matches: [] };
  }

  let working = input;
  const matches: RedactionMatch[] = [];
  const valueToToken = new Map<string, string>();
  const categoryCounters = new Map<string, number>();

  const registerReplacement = (
    original: string,
    category: RedactionMatch['category'],
    prefix: string,
    source: RedactionMatch['source'],
  ): string => {
    const existing = valueToToken.get(original);
    if (existing) return existing;

    let nextCount = (categoryCounters.get(prefix) ?? 0) + 1;
    while (input.includes(`[${prefix}_${nextCount}]`)) nextCount++;
    categoryCounters.set(prefix, nextCount);
    const token = `[${prefix}_${nextCount}]`;
    valueToToken.set(original, token);
    matches.push({ token, category, original, source });
    return token;
  };

  for (const spec of PATTERN_SPECS) {
    working = working.replace(spec.regex, (matched) =>
      registerReplacement(matched, spec.category, spec.prefix, 'pattern'),
    );
  }

  // Optional entities discovered by on-device Gemini Nano (names, orgs, custom secrets).
  // Combine longest-first in one regex so matches stay left-to-right without substring collisions.
  const sortedExtra = [...extraEntities]
    .filter((item) => item.original.trim().length >= 3)
    .sort((a, b) => b.original.length - a.original.length);

  if (sortedExtra.length > 0) {
    const categoryByValue = new Map<string, RedactionMatch['category']>();
    for (const item of sortedExtra) {
      if (!categoryByValue.has(item.original)) {
        categoryByValue.set(item.original, item.category ?? 'PERSON_OR_ORG');
      }
    }
    const alternation = [...categoryByValue.keys()]
      .map((val) => val.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    // Do not let semantic entities match inside placeholders already introduced above.
    const combinedRegex = new RegExp(`(\\[(?:SECRET|EMAIL|ID|CARD|AMOUNT|PHONE|ENTITY)_\\d+\\])|${alternation}`, 'g');
    working = working.replace(combinedRegex, (matched, placeholder: string | undefined) => {
      if (placeholder) return matched;
      const category = categoryByValue.get(matched) ?? 'PERSON_OR_ORG';
      const prefix = category === 'PERSON_OR_ORG' ? 'ENTITY' : category;
      return registerReplacement(matched, category, prefix, 'on-device-ai');
    });
  }

  return { scrubbedText: working, matches };
}

/**
 * Restores masked placeholders back to original local values strictly inside the browser.
 */
export function rehydrateSensitiveData(text: string, matches: RedactionMatch[]): string {
  if (!text || matches.length === 0) return text;
  const originals = new Map(matches.map((match) => [match.token, match.original]));
  const tokens = [...originals.keys()]
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  // One pass prevents a restored original from being interpreted as another token.
  return text.replace(new RegExp(tokens, 'g'), (token) => originals.get(token)!);
}
