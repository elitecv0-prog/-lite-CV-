import type { CvData, CvEducation, CvLanguage } from '../types/cv.ts';

const ACADEMIC_DEGREE_REGEX =
  /\b(bac|baccalaureat|bts|dut|deug|deust|but|licence|bachelor|master|msc|mba|maitrise|doctorat|phd|ingenieur|diplome d['’ ]etat|diplome universitaire|du|cap|bep|brevet|classe preparatoire|prepa|universite|university|faculty|faculte|ecole superieure|ecole nationale|institut superieur|lycee|college)\b/i;

const SHORT_COURSE_CERT_REGEX =
  /\b(certificat|certification|attestation|certificate|mooc|coursera|udemy|edx|openclassrooms|linkedin learning|bootcamp|workshop|seminaire|seminar|atelier|habilitation|pmp|scrum|agile|itil|aws|azure|google analytics|google ads|toeic|toefl|ielts|delf|dalf|tcf|tef|permis|secourisme|sst|formation courte|short course|badge|iso\s*(?:9001|14001|22000|27001|31000|45001))\b/i;

export function normalizeComparisonKey(value: string): string {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`\-_/\\.,:;()[\]{}•·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAcademicDegreeEntry(edu: Partial<CvEducation>): boolean {
  const combined = normalizeComparisonKey(
    `${edu.degree || ''} ${edu.school || ''} ${edu.details || ''}`
  );
  if (!combined) return false;
  return ACADEMIC_DEGREE_REGEX.test(combined);
}

export function isShortCourseOrCertificationEntry(edu: Partial<CvEducation>): boolean {
  const combined = normalizeComparisonKey(
    `${edu.degree || ''} ${edu.school || ''} ${edu.details || ''}`
  );
  if (!combined) return false;
  if (ACADEMIC_DEGREE_REGEX.test(combined)) return false;
  return SHORT_COURSE_CERT_REGEX.test(combined);
}

// Strip ONLY true bullet symbols (•, -, –, —, *, ·, ▪, ➢, ✓, ◦, ‣, ●, ○, ■, □, ►, ▸, ➤, ✔, ☑)
// and numeric list markers like "1. " or "1) ".
// Never treat an alphabetic letter (e.g. "I", "l", "a") as a bullet.
const LEADING_BULLET_OR_NUMBER_REGEX =
  /^(?:[•–—*·▪➢✓◦‣●○■□►▸➤✔☑]+\s*|-(?:\s+|(?=[A-Za-zÀ-ÖØ-öø-ÿ]))|\d{1,3}[.)]\s+)/;

export function stripImportedBulletPrefix(value: string): string {
  let current = String(value || '').trim();
  while (current) {
    const next = current.replace(LEADING_BULLET_OR_NUMBER_REGEX, '').trimStart();
    if (next === current) break;
    current = next;
  }
  return current.trim();
}

export interface ParsedCertificationEntry {
  title: string;
  issuer: string;
  date: string;
}

const MONTH_PATTERN_SRC =
  '(?:janvier|janv\\.?|f[eé]vrier|f[eé]vr\\.?|mars|avril|avr\\.?|mai|juin|juillet|juil\\.?|ao[uû]t|septembre|sept\\.?|octobre|oct\\.?|novembre|nov\\.?|d[eé]cembre|d[eé]c\\.?|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const CERT_DATE_PHRASE_SRC = `(?:(?:depuis|since|en|in)\\s+)?(?:(?:\\d{1,2}\\s+)?${MONTH_PATTERN_SRC}\\s+(?:19|20)\\d{2}|(?:\\d{1,2}[\\/\\-.])?(?:19|20)\\d{2})(?:\\s*[-–—àau/]+\\s*(?:(?:\\d{1,2}\\s+)?${MONTH_PATTERN_SRC}\\s+(?:19|20)\\d{2}|(?:\\d{1,2}[\\/\\-.])?(?:19|20)\\d{2}|pr[eé]sent|present|aujourd'?hui|en\\s+cours))?`;

const WHOLE_DATE_REGEX = new RegExp(`^${CERT_DATE_PHRASE_SRC}$`, 'i');
const TRAILING_PAREN_DATE_REGEX = new RegExp(`\\s*\\((${CERT_DATE_PHRASE_SRC})\\)\\s*$`, 'i');
const INLINE_PAREN_DATE_REGEX = new RegExp(`\\s*\\((${CERT_DATE_PHRASE_SRC})\\)\\s*`, 'i');
const LEADING_DATE_SEP_REGEX = new RegExp(
  `^(${CERT_DATE_PHRASE_SRC})\\s*(?:[:|\\-–—]|[,·])\\s*(.+)$`,
  'i'
);
const LEADING_MONTH_YEAR_SPACE_REGEX = new RegExp(
  `^((?:\\d{1,2}\\s+)?${MONTH_PATTERN_SRC}\\s+(?:19|20)\\d{2})\\s+([A-ZÀ-Ÿ].+)$`,
  'i'
);

export function isCertificationDateSegment(segment: string): boolean {
  const clean = segment.trim();
  if (!clean) return false;
  return WHOLE_DATE_REGEX.test(clean);
}

export function parseCertificationEntry(raw: string): ParsedCertificationEntry {
  let working = stripImportedBulletPrefix(raw);
  if (!working) {
    return { title: '', issuer: '', date: '' };
  }

  let date = '';

  // 1. Trailing parenthetical date: "Titre — Organisme (Octobre 2026)"
  const trailingMatch = working.match(TRAILING_PAREN_DATE_REGEX);
  if (trailingMatch && trailingMatch[1]) {
    date = trailingMatch[1].trim();
    working = working.slice(0, working.length - trailingMatch[0].length).trim();
  }

  // 2. Leading date prefix before punctuation or capitalized title: "Octobre 2026 : Formation ..."
  const leadingSepMatch = working.match(LEADING_DATE_SEP_REGEX);
  if (leadingSepMatch && leadingSepMatch[1] && leadingSepMatch[2]) {
    if (!date) date = leadingSepMatch[1].trim();
    working = leadingSepMatch[2].trim();
  } else {
    const leadingSpaceMatch = working.match(LEADING_MONTH_YEAR_SPACE_REGEX);
    if (leadingSpaceMatch && leadingSpaceMatch[1] && leadingSpaceMatch[2]) {
      if (!date) date = leadingSpaceMatch[1].trim();
      working = leadingSpaceMatch[2].trim();
    }
  }

  // 3. Inline parenthetical date anywhere else: "Certification PMP (Octobre 2026) — PMI"
  if (!date) {
    const inlineMatch = working.match(INLINE_PAREN_DATE_REGEX);
    if (inlineMatch && inlineMatch[1]) {
      date = inlineMatch[1].trim();
      working = working.replace(INLINE_PAREN_DATE_REGEX, ' ').replace(/\s+/g, ' ').trim();
    }
  }

  // 4. Split structured parts by " — ", " – ", " | ", or " - " (preserving hyphenated words)
  let parts = working
    .split(/\s*(?:[—–|]|(?:\s-\s))\s*/)
    .map((p) => p.replace(/^[:,\-–—|\s]+|[:,\-–—|\s]+$/g, '').trim())
    .filter(Boolean);

  if (parts.length >= 2 && isCertificationDateSegment(parts[0])) {
    if (!date) date = parts[0];
    parts = parts.slice(1);
  }
  if (parts.length >= 2 && isCertificationDateSegment(parts[parts.length - 1])) {
    if (!date) date = parts[parts.length - 1];
    parts = parts.slice(0, -1);
  }

  // Remove accidental duplicate trailing date if already extracted
  if (parts.length === 1 && !date) {
    const trailingSepDate = parts[0].match(
      new RegExp(`^(.+?)\\s*(?:,|\\s+[-–—|]\\s+)\\s*(${CERT_DATE_PHRASE_SRC})$`, 'i')
    );
    if (trailingSepDate && trailingSepDate[1] && trailingSepDate[2]) {
      parts = [trailingSepDate[1].trim()];
      date = trailingSepDate[2].trim();
    }
  }

  const title = parts[0] || working;
  const issuer = parts.slice(1).join(' — ').trim();

  return {
    title: title.trim(),
    issuer,
    date: date.trim(),
  };
}

function dedupeStringListPreserveNumbers(items: string[] | undefined): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = stripImportedBulletPrefix(String(raw || ''));
    if (!clean) continue;
    const key = normalizeComparisonKey(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function credentialsOverlap(aRaw: string, bRaw: string): boolean {
  const a = normalizeComparisonKey(aRaw);
  const b = normalizeComparisonKey(bRaw);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = a.length <= b.length ? b : a;
  if (shorter.length < 6) return false;
  const paddedLonger = ` ${longer} `;
  return paddedLonger.includes(` ${shorter} `);
}

export function deduplicateEducationAndCertifications(
  cv: CvData,
  options?: { classifyShortCourses?: boolean }
): CvData {
  const rawCerts = dedupeStringListPreserveNumbers(cv.certifications);
  const certKeys = new Set(rawCerts.map((c) => normalizeComparisonKey(c)));
  const extraCerts: string[] = [...rawCerts];

  const seenEdu = new Set<string>();
  const filteredEdu: CvEducation[] = [];

  for (const rawEdu of cv.education || []) {
    const edu: CvEducation = {
      degree: String(rawEdu?.degree || '').trim(),
      school: String(rawEdu?.school || '').trim(),
      period: String(rawEdu?.period || '').trim(),
      details: String(rawEdu?.details || '').trim(),
    };
    if (!edu.degree && !edu.school && !edu.period && !edu.details) continue;

    const isDegree = isAcademicDegreeEntry(edu);
    const eduCandidates = isDegree
      ? [
          edu.degree,
          [edu.degree, edu.school].filter(Boolean).join(' '),
          [edu.degree, edu.school, edu.period].filter(Boolean).join(' '),
        ].filter(Boolean)
      : [
          edu.degree,
          [edu.degree, edu.school].filter(Boolean).join(' '),
          [edu.degree, edu.period].filter(Boolean).join(' '),
          [edu.degree, edu.school, edu.period].filter(Boolean).join(' '),
          [edu.degree, edu.details].filter(Boolean).join(' '),
        ].filter(Boolean);

    const matchesExistingCert = extraCerts.some((cert) => {
      const certNorm = normalizeComparisonKey(cert);
      if (!certNorm) return false;
      if (isDegree) {
        const degreeNorm = normalizeComparisonKey(edu.degree);
        const fullNorm = normalizeComparisonKey([edu.degree, edu.school].filter(Boolean).join(' '));
        return (
          (degreeNorm.length >= 6 && credentialsOverlap(edu.degree, cert)) ||
          fullNorm === certNorm
        );
      }
      return eduCandidates.some((cand) => credentialsOverlap(cand, cert));
    });

    if (matchesExistingCert) {
      // Already in Certifications — never repeat it in Education / Formation
      continue;
    }

    if (options?.classifyShortCourses && isShortCourseOrCertificationEntry(edu)) {
      const combined = [edu.degree, edu.school, edu.period ? `(${edu.period})` : '']
        .filter(Boolean)
        .join(' — ')
        .replace(' — (', ' (');
      const parsed = parseCertificationEntry(combined);
      const normalizedTitle = parsed.title || edu.degree;
      const normalizedIssuer = parsed.issuer || (edu.school && edu.school !== normalizedTitle ? edu.school : '');
      const normalizedDate = parsed.date || edu.period;
      const certText = [
        normalizedTitle,
        normalizedIssuer,
        normalizedDate ? `(${normalizedDate})` : '',
      ]
        .filter(Boolean)
        .join(' — ')
        .replace(' — (', ' (');
      const certKey = normalizeComparisonKey(certText);
      if (certKey && !certKeys.has(certKey)) {
        certKeys.add(certKey);
        extraCerts.push(certText);
      }
      continue;
    }

    const eduKey = normalizeComparisonKey(
      `${edu.degree}|${edu.school}|${edu.period}|${edu.details}`
    );
    if (!seenEdu.has(eduKey)) {
      seenEdu.add(eduKey);
      filteredEdu.push(edu);
    }
  }

  const dedupedExps = (cv.experiences || []).map((exp) => ({
    ...exp,
    highlights: dedupeStringListPreserveNumbers(exp.highlights),
  }));

  return {
    ...cv,
    experiences: dedupedExps,
    education: filteredEdu,
    certifications: extraCerts,
    skills: dedupeStringListPreserveNumbers(cv.skills),
    languages: dedupeStringListPreserveNumbers(cv.languages),
    qualities: cv.qualities ? dedupeStringListPreserveNumbers(cv.qualities) : cv.qualities,
    interests: cv.interests ? dedupeStringListPreserveNumbers(cv.interests) : cv.interests,
  };
}

const FR_TEXT_MARKERS =
  /\b(avec|pour|dans|des|les|une|sur|chez|gestion|developpement|responsable|stage|experience|entreprise|competences|francais|anglais|courant|bilingue|ans|mois|depuis|licence|bac|maitrise|projet|equipe|suivi|mise en place|realisation|formation|diplome|etudes|poste|activites|client|clients|vente|ventes|analyse|coordination)\b/gi;

const EN_TEXT_MARKERS =
  /\b(the|and|with|for|from|managed|developed|led|experience|work|skills|education|bachelor|master|degree|university|team|project|projects|present|current|fluent|native|english|years|months|responsible|implemented|designed|achieved|built|created|oversaw|sales|customer|clients|coordination|analysis|summary)\b/gi;

export function detectCvContentLanguage(cv?: Partial<CvData> | null): CvLanguage {
  if (!cv) return 'fr';

  const parts: string[] = [];
  if (cv.headline) parts.push(cv.headline);
  if (cv.summary) parts.push(cv.summary);
  for (const exp of cv.experiences || []) {
    if (exp.role) parts.push(exp.role);
    if (Array.isArray(exp.highlights)) parts.push(...exp.highlights);
  }
  for (const edu of cv.education || []) {
    if (edu.degree) parts.push(edu.degree);
    if (edu.details) parts.push(edu.details);
  }
  for (const proj of cv.projects || []) {
    if (proj.title) parts.push(proj.title);
    if (proj.description) parts.push(proj.description);
  }
  if (Array.isArray(cv.skills)) parts.push(...cv.skills);
  if (Array.isArray(cv.certifications)) parts.push(...cv.certifications);
  if (Array.isArray(cv.languages)) parts.push(...cv.languages);

  const combined = parts.join(' ').trim();
  if (combined.length < 8) {
    return 'fr';
  }

  const frAccentHits = (combined.match(/[éèêëàâäçùûüôöîïœæ]/gi) || []).length;
  const ascii = combined
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const frWordHits = (ascii.match(FR_TEXT_MARKERS) || []).length;
  const enWordHits = (ascii.match(EN_TEXT_MARKERS) || []).length;

  if (frAccentHits > 0 && frWordHits >= enWordHits) {
    return 'fr';
  }
  if (enWordHits >= 2 && enWordHits > frWordHits * 1.4 && frAccentHits <= 1) {
    return 'en';
  }
  if (enWordHits > 0 && frWordHits === 0 && frAccentHits === 0) {
    return 'en';
  }
  return 'fr';
}

export function resolveEffectiveHeadingLanguage(cv?: Partial<CvData> | null): CvLanguage {
  if (!cv) return 'fr';
  if (cv.englishTranslationValidated === true) {
    return 'en';
  }
  const contentLang = detectCvContentLanguage(cv);
  if (cv.cvFormat === 'canada' && cv.cvLanguage === 'fr' && contentLang !== 'en') {
    return 'fr';
  }
  return contentLang;
}
