import type { CvLanguage } from '../types/cv.ts';

export interface LanguageLevelOption {
  value: string;
  enValue: string;
  dots: number;
  pct: number;
}

export const LANGUAGE_LEVEL_OPTIONS: readonly LanguageLevelOption[] = [
  { value: 'Débutant (A1)', enValue: 'Beginner (A1)', dots: 1, pct: 20 },
  { value: 'Élémentaire (A2)', enValue: 'Elementary (A2)', dots: 2, pct: 35 },
  { value: 'Intermédiaire (B1)', enValue: 'Intermediate (B1)', dots: 3, pct: 55 },
  { value: 'Intermédiaire avancé (B2)', enValue: 'Upper-Intermediate (B2)', dots: 4, pct: 72 },
  { value: 'Courant (C1)', enValue: 'Fluent (C1)', dots: 5, pct: 88 },
  { value: 'Bilingue / Natif (C2)', enValue: 'Bilingual / Native (C2)', dots: 5, pct: 100 },
] as const;

export const LANGUAGE_SUGGESTIONS: readonly string[] = [
  'Français',
  'Anglais',
  'Fon',
  'Yoruba',
  'Espagnol',
  'Allemand',
  'Arabe',
  'Portugais',
  'Wolof',
  'Éwé',
  'Mooré',
  'Bambara',
  'Italien',
  'Chinois (Mandarin)',
];

export interface LanguageEntry {
  name: string;
  level: string;
}

export function matchStandardLanguageLevel(rawLevel: string): string {
  const s = (rawLevel || '').trim();
  if (!s) return '';

  const exact = LANGUAGE_LEVEL_OPTIONS.find(
    (opt) =>
      opt.value.toLowerCase() === s.toLowerCase() || opt.enValue.toLowerCase() === s.toLowerCase()
  );
  if (exact) return exact.value;

  const lower = s.toLowerCase();
  if (
    /\bc2\b/i.test(s) ||
    lower.includes('bilingue') ||
    lower.includes('bilingual') ||
    lower.includes('natif') ||
    lower.includes('native') ||
    lower.includes('maternelle') ||
    lower.includes('mother tongue')
  ) {
    return 'Bilingue / Natif (C2)';
  }
  if (
    /\bc1\b/i.test(s) ||
    lower.includes('courant') ||
    lower.includes('fluent') ||
    lower.includes('proficient') ||
    lower.includes('maîtrise') ||
    lower.includes('maitrise')
  ) {
    return 'Courant (C1)';
  }
  if (
    /\bb2\b/i.test(s) ||
    lower.includes('intermédiaire avancé') ||
    lower.includes('intermediaire avance') ||
    lower.includes('upper-intermediate') ||
    lower.includes('upper intermediate') ||
    lower.includes('advanced') ||
    lower.includes('avancé') ||
    lower.includes('avance') ||
    lower.includes('professionnel') ||
    lower.includes('professional')
  ) {
    return 'Intermédiaire avancé (B2)';
  }
  if (
    /\bb1\b/i.test(s) ||
    lower.includes('intermédiaire') ||
    lower.includes('intermediaire') ||
    lower.includes('intermediate') ||
    lower.includes('conversationnel') ||
    lower.includes('conversational') ||
    lower.includes('moyen')
  ) {
    return 'Intermédiaire (B1)';
  }
  if (
    /\ba2\b/i.test(s) ||
    lower.includes('élémentaire') ||
    lower.includes('elementaire') ||
    lower.includes('elementary') ||
    lower.includes('scolaire') ||
    lower.includes('pre-intermediate') ||
    lower.includes('pré-intermédiaire')
  ) {
    return 'Élémentaire (A2)';
  }
  if (
    /\ba1\b/i.test(s) ||
    lower.includes('débutant') ||
    lower.includes('debutant') ||
    lower.includes('beginner') ||
    lower.includes('notions') ||
    lower.includes('basic') ||
    lower.includes('basique')
  ) {
    return 'Débutant (A1)';
  }

  return '';
}

export function formatStandardLanguageLevelForLang(
  rawOrStandardLevel: string,
  lang: CvLanguage = 'fr'
): string {
  const matched = matchStandardLanguageLevel(rawOrStandardLevel);
  if (!matched) return (rawOrStandardLevel || '').trim();
  const opt = LANGUAGE_LEVEL_OPTIONS.find((o) => o.value === matched);
  if (!opt) return matched;
  return lang === 'en' ? opt.enValue : opt.value;
}

export function parseLanguageString(raw: string, lang: CvLanguage = 'fr'): LanguageEntry {
  const trimmed = (raw || '').trim();
  if (!trimmed) return { name: '', level: '' };

  // Pattern 1: "Langue — Niveau" or "Langue - Niveau" or "Langue : Niveau" (outside parentheses)
  const sepMatch = trimmed.match(/^(.+?)\s*(?:—|–|:|\s-\s)\s*(.+)$/);
  if (sepMatch) {
    const left = sepMatch[1].trim();
    const right = sepMatch[2].trim();
    const openParens = (left.match(/\(/g) || []).length;
    const closeParens = (left.match(/\)/g) || []).length;
    if (openParens === closeParens) {
      const matchedRight = matchStandardLanguageLevel(right);
      if (matchedRight) {
        return { name: left, level: formatStandardLanguageLevelForLang(matchedRight, lang) };
      }
      if (right) {
        return { name: left, level: right };
      }
    }
  }

  // Pattern 2: "Langue (Niveau)" e.g. "Anglais (Courant C1)", "Français (Natif)", "Anglais (B2)"
  const parenMatch = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    const baseName = parenMatch[1].trim();
    const inside = parenMatch[2].trim();
    const matchedInside = matchStandardLanguageLevel(inside);
    if (matchedInside) {
      return { name: baseName, level: formatStandardLanguageLevelForLang(matchedInside, lang) };
    }
  }

  // Pattern 3: Whole string contains CEFR code or level keyword after space e.g. "Anglais C1", "Espagnol courant"
  const words = trimmed.split(/\s+/);
  if (words.length >= 2) {
    const tail = words.slice(1).join(' ');
    const matchedTail = matchStandardLanguageLevel(tail);
    if (matchedTail) {
      if (
        /^(A1|A2|B1|B2|C1|C2|débutant|debutant|beginner|élémentaire|elementaire|elementary|intermédiaire|intermediaire|intermediate|upper-intermediate|courant|fluent|bilingue|bilingual|natif|native|maternelle|notions)/i.test(
          tail
        )
      ) {
        return { name: words[0], level: formatStandardLanguageLevelForLang(matchedTail, lang) };
      }
    }
  }

  // Fallback: detect any recognizable level anywhere inside imported text while preserving base word
  const fallbackLevel = matchStandardLanguageLevel(trimmed);
  if (fallbackLevel) {
    const strippedName = trimmed
      .replace(/\([^)]*\)/g, '')
      .replace(/\b(A1|A2|B1|B2|C1|C2)\b/gi, '')
      .trim();
    return {
      name: strippedName || trimmed,
      level: formatStandardLanguageLevelForLang(fallbackLevel, lang),
    };
  }

  return { name: trimmed, level: '' };
}

export function formatLanguageEntry(entry: LanguageEntry): string {
  const name = (entry.name || '').trim();
  const level = (entry.level || '').trim();
  if (!name) return '';
  return level ? `${name} — ${level}` : name;
}

export function buildLanguageRowsFromCv(languages: string[] | undefined): LanguageEntry[] {
  const expanded = (languages || []).flatMap((item) =>
    String(item || '')
      .split(/[,;](?![^()]*\))/)
      .map((part) => part.trim())
      .filter(Boolean)
  );
  const parsed = expanded
    .map((item) => parseLanguageString(item))
    .filter((entry) => entry.name.length > 0);
  return parsed.length > 0 ? parsed : [{ name: '', level: '' }];
}

export function getLanguageLevelMetrics(levelOrRaw: string): {
  dots: number;
  pct: number;
  hasLevel: boolean;
} {
  const matched = matchStandardLanguageLevel(levelOrRaw);
  const found = LANGUAGE_LEVEL_OPTIONS.find((opt) => opt.value === matched);
  if (found) {
    return { dots: found.dots, pct: found.pct, hasLevel: true };
  }
  return { dots: 0, pct: 0, hasLevel: false };
}

export function formatLanguageDisplayLabel(
  raw: string,
  lang: CvLanguage = 'fr'
): {
  display: string;
  dots: number;
  pct: number;
  hasLevel: boolean;
} {
  const parsed = parseLanguageString(raw, lang);
  const display = formatLanguageEntry(parsed) || (raw || '').trim();
  const metrics = getLanguageLevelMetrics(parsed.level || raw);
  return { display, ...metrics };
}
