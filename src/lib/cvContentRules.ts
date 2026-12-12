import type { CvData, CvEducation, CvLanguage } from '../types/cv.ts';

const ACADEMIC_DEGREE_REGEX =
  /\b(certificat\s+d['’ ]etudes(?:\s+primaires(?:\s+elementaires)?)?|cepe?|cfee|bepc|dfeb|bac|baccalaureat|bacc|probatoire|bts|dut|deug|deust|but|licence|bachelor|master|msc|mba|maitrise|doctorat|phd|ingenieur|diplome\s+d['’ ]etat|diplome\s+universitaire|cap|bep|brevet(?:\s+(?:des\s+colleges|d['’ ]etudes(?:\s+du\s+premier\s+cycle)?))?|classe\s+preparatoire|prepa|universite|university|faculty|faculte|ecole\s+superieure|ecole\s+nationale|ecole\s+primaire|institut\s+superieur|lycee|college)\b/i;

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
  const rawCombined = `${edu.degree || ''} ${edu.school || ''} ${edu.details || ''}`.trim();
  const combined = normalizeComparisonKey(rawCombined);
  if (!combined) return false;
  if (ACADEMIC_DEGREE_REGEX.test(combined)) return true;
  // Uppercase "DU <Spécialité>" (Diplôme Universitaire), without matching French preposition "du"
  return /\bDU\s+[A-ZÀ-Ÿ]/.test(rawCombined);
}

export function isShortCourseOrCertificationEntry(edu: Partial<CvEducation>): boolean {
  const combined = normalizeComparisonKey(
    `${edu.degree || ''} ${edu.school || ''} ${edu.details || ''}`
  );
  if (!combined) return false;
  if (isAcademicDegreeEntry(edu)) return false;
  return SHORT_COURSE_CERT_REGEX.test(combined);
}

// Strip ONLY true bullet symbols (•, -, –, —, *, ·, ▪, ➢, ✓, ◦, ‣, ●, ○, ■, □, ►, ▸, ➤, ✔, ☑)
// and numeric list markers like "1. " or "1) ".
// Never treat an alphabetic letter (e.g. "I", "l", "a") as a bullet, and never alter numbers like "5 ans" or "05".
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
const MONTH_ONLY_REGEX = new RegExp(`^${MONTH_PATTERN_SRC}$`, 'i');
const YEAR_ONLY_REGEX = /^(?:19|20)\d{2}$/;
const SPLIT_MONTH_YEAR_NEWLINE_REGEX = new RegExp(
  `(${MONTH_PATTERN_SRC})\\s*[\\r\\n]+\\s*((?:19|20)\\d{2})`,
  'gi'
);
const JOIN_MONTH_YEAR_NBSP_REGEX = new RegExp(
  `\\b(${MONTH_PATTERN_SRC})\\s+((?:19|20)\\d{2})\\b`,
  'gi'
);
const JOIN_DAY_MONTH_NBSP_REGEX = new RegExp(
  `\\b(\\d{1,2})\\s+(${MONTH_PATTERN_SRC})\\b`,
  'gi'
);
const TRAILING_PAREN_DATE_REGEX = new RegExp(`\\s*\\((${CERT_DATE_PHRASE_SRC})\\)\\s*$`, 'i');
const INLINE_PAREN_DATE_REGEX = new RegExp(`\\s*\\((${CERT_DATE_PHRASE_SRC})\\)\\s*`, 'i');
const LEADING_DATE_SEP_REGEX = new RegExp(
  `^(${CERT_DATE_PHRASE_SRC})\\s*(?:[:|\\-–—]|[,·])\\s*(.+)$`,
  'i'
);
const LEADING_MONTH_YEAR_SPACE_REGEX = new RegExp(
  `^((?:\\d{1,2}\\s+)?${MONTH_PATTERN_SRC}\\s+(?:19|20)\\d{2})\\s+([^\\d].+)$`,
  'i'
);
const LEADING_BARE_MONTH_SEP_REGEX = new RegExp(
  `^(${MONTH_PATTERN_SRC})\\s*(?:[:|\\-–—]|[,·])\\s*(.+)$`,
  'i'
);

export function isCertificationDateSegment(segment: string): boolean {
  const clean = segment.trim();
  if (!clean) return false;
  return WHOLE_DATE_REGEX.test(clean);
}

/**
 * Keeps month and year bound with a non-breaking space so a month name
 * never sits alone on a line when displayed in Preview, PDF, or Word.
 */
export function keepCertificationDateTogether(dateText: string): string {
  return String(dateText || '')
    .trim()
    .replace(JOIN_DAY_MONTH_NBSP_REGEX, '$1\u00A0$2')
    .replace(JOIN_MONTH_YEAR_NBSP_REGEX, '$1\u00A0$2');
}

export function parseCertificationEntry(raw: string): ParsedCertificationEntry {
  const normalizedNewlines = String(raw || '')
    .replace(SPLIT_MONTH_YEAR_NEWLINE_REGEX, '$1 $2')
    .replace(/[\r\n]+/g, ' — ');
  let working = stripImportedBulletPrefix(normalizedNewlines);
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

  // 2. Leading date prefix before punctuation or title: "Octobre 2026 : Formation ..."
  const leadingSepMatch = working.match(LEADING_DATE_SEP_REGEX);
  if (leadingSepMatch && leadingSepMatch[1] && leadingSepMatch[2]) {
    if (!date) date = leadingSepMatch[1].trim();
    working = leadingSepMatch[2].trim();
  } else {
    const leadingSpaceMatch = working.match(LEADING_MONTH_YEAR_SPACE_REGEX);
    if (leadingSpaceMatch && leadingSpaceMatch[1] && leadingSpaceMatch[2]) {
      if (!date) date = leadingSpaceMatch[1].trim();
      working = leadingSpaceMatch[2].trim();
    } else {
      const bareMonthMatch = working.match(LEADING_BARE_MONTH_SEP_REGEX);
      if (bareMonthMatch && bareMonthMatch[1] && bareMonthMatch[2]) {
        if (!date) date = bareMonthMatch[1].trim();
        working = bareMonthMatch[2].trim();
      }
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
  const rawParts = working
    .split(/\s*(?:[—–|]|(?:\s-\s))\s*/)
    .map((p) => p.replace(/^[:,\-–—|\s]+|[:,\-–—|\s]+$/g, '').trim())
    .filter(Boolean);

  // Merge adjacent [Month, Year] segments so a month is never stranded alone
  const parts: string[] = [];
  for (let i = 0; i < rawParts.length; i++) {
    const cur = rawParts[i];
    const nxt = rawParts[i + 1];
    if (nxt && MONTH_ONLY_REGEX.test(cur) && YEAR_ONLY_REGEX.test(nxt)) {
      parts.push(`${cur} ${nxt}`);
      i++;
    } else {
      parts.push(cur);
    }
  }

  const nonDateParts: string[] = [];
  for (const part of parts) {
    if (isCertificationDateSegment(part)) {
      if (!date) date = part;
    } else if (MONTH_ONLY_REGEX.test(part)) {
      if (date && YEAR_ONLY_REGEX.test(date)) {
        date = `${part} ${date}`;
      } else if (!date) {
        date = part;
      }
    } else {
      nonDateParts.push(part);
    }
  }

  // Check trailing comma/dash date if still missing
  if (nonDateParts.length === 1 && !date) {
    const trailingSepDate = nonDateParts[0].match(
      new RegExp(`^(.+?)\\s*(?:,|\\s+[-–—|]\\s+)\\s*(${CERT_DATE_PHRASE_SRC})$`, 'i')
    );
    if (trailingSepDate && trailingSepDate[1] && trailingSepDate[2]) {
      nonDateParts[0] = trailingSepDate[1].trim();
      date = trailingSepDate[2].trim();
    }
  }

  // Never keep a lone month without year as a separate orphan date if a year exists nowhere;
  // only emit standalone dates that have a year/full period, or fold bare month cleanly if needed
  const cleanDate = date.trim();
  const title = nonDateParts[0] || working;
  const issuer = nonDateParts.slice(1).join(' — ').trim();

  return {
    title: title.trim(),
    issuer,
    date: MONTH_ONLY_REGEX.test(cleanDate) ? '' : cleanDate,
  };
}

export function formatCanonicalCertificationString(parsed: ParsedCertificationEntry): string {
  const base = [parsed.title, parsed.issuer].filter(Boolean).join(' — ');
  if (parsed.date) {
    return base ? `${base} (${parsed.date})` : parsed.date;
  }
  return base;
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

function extractNumericMarkers(text: string): string[] {
  return (normalizeComparisonKey(text).match(/\b\d+\b/g) || []).sort();
}

function scoreParsedCertification(parsed: ParsedCertificationEntry, raw: string): number {
  let score = 0;
  if (parsed.title) score += 20 + Math.min(100, parsed.title.length);
  if (parsed.issuer) score += 200 + Math.min(60, parsed.issuer.length) * 0.5;
  if (parsed.date) score += 200 + Math.min(40, parsed.date.length) * 0.5;
  score += Math.min(160, raw.trim().length) * 0.1;
  return score;
}

function certificationsReferToSameCredential(aRaw: string, bRaw: string): boolean {
  const fullA = normalizeComparisonKey(aRaw);
  const fullB = normalizeComparisonKey(bRaw);
  if (!fullA || !fullB) return false;
  if (fullA === fullB) return true;

  const pa = parseCertificationEntry(aRaw);
  const pb = parseCertificationEntry(bRaw);
  const titleA = normalizeComparisonKey(pa.title);
  const titleB = normalizeComparisonKey(pb.title);
  const issuerA = normalizeComparisonKey(pa.issuer);
  const issuerB = normalizeComparisonKey(pb.issuer);
  const dateA = normalizeComparisonKey(pa.date);
  const dateB = normalizeComparisonKey(pb.date);

  // Different standard numbers (e.g. ISO 9001 vs ISO 45001) are distinct certifications
  const numsA = extractNumericMarkers(titleA || fullA);
  const numsB = extractNumericMarkers(titleB || fullB);
  if (numsA.length > 0 && numsB.length > 0 && numsA.join(',') !== numsB.join(',')) {
    return false;
  }

  // Conflicting explicit dates (e.g. 2021 vs 2026) are kept separate unless one lacks date or includes the other
  if (dateA && dateB && dateA !== dateB && !dateA.includes(dateB) && !dateB.includes(dateA)) {
    return false;
  }

  // Conflicting explicit issuers are kept separate unless one lacks issuer or overlaps
  if (issuerA && issuerB && issuerA !== issuerB && !credentialsOverlap(issuerA, issuerB)) {
    return false;
  }

  if (titleA && titleB) {
    if (titleA === titleB) return true;
    if (credentialsOverlap(titleA, titleB)) return true;
    // Handle short acronyms like "SST" vs "SST Sauveteur Secouriste du Travail" or "Formation SST"
    const shorterTitle = titleA.length <= titleB.length ? titleA : titleB;
    const longerTitle = titleA.length <= titleB.length ? titleB : titleA;
    const GENERIC_CERT_WORDS = new Set([
      'certificat',
      'certification',
      'attestation',
      'formation',
      'training',
      'course',
      'workshop',
      'atelier',
      'seminaire',
      'seminar',
      'diplome',
      'badge',
    ]);
    if (
      shorterTitle.length >= 2 &&
      !GENERIC_CERT_WORDS.has(shorterTitle) &&
      ` ${longerTitle} `.includes(` ${shorterTitle} `)
    ) {
      return true;
    }
  }

  return credentialsOverlap(fullA, fullB);
}

export function dedupeCertificationsKeepMostComplete(items: string[] | undefined): string[] {
  if (!Array.isArray(items)) return [];
  const entries: { canonical: string; parsed: ParsedCertificationEntry; score: number }[] = [];

  for (const rawItem of items) {
    const clean = stripImportedBulletPrefix(String(rawItem || ''));
    if (!clean) continue;
    const parsed = parseCertificationEntry(clean);
    const canonical = formatCanonicalCertificationString(parsed) || clean;
    const score = scoreParsedCertification(parsed, canonical);

    const matchIdx = entries.findIndex((existing) =>
      certificationsReferToSameCredential(existing.canonical, canonical)
    );
    if (matchIdx >= 0) {
      if (score > entries[matchIdx].score) {
        entries[matchIdx] = { canonical, parsed, score };
      }
    } else {
      entries.push({ canonical, parsed, score });
    }
  }

  return entries.map((e) => e.canonical);
}

export function deduplicateEducationAndCertifications(
  cv: CvData,
  options?: { classifyShortCourses?: boolean }
): CvData {
  const initialCerts = dedupeStringListPreserveNumbers(cv.certifications);
  const keptCertCandidates: string[] = [];
  const movedDegreesFromCerts: CvEducation[] = [];

  // School & university diplomas MUST always live in Education / Formation, never in Certifications
  for (const cert of initialCerts) {
    const parsed = parseCertificationEntry(cert);
    const asEdu: CvEducation = {
      degree: parsed.title || cert,
      school: parsed.issuer,
      period: parsed.date,
      details: '',
    };
    if (isAcademicDegreeEntry(asEdu) || isAcademicDegreeEntry({ degree: cert })) {
      movedDegreesFromCerts.push(asEdu);
    } else {
      keptCertCandidates.push(cert);
    }
  }

  let extraCerts = dedupeCertificationsKeepMostComplete(keptCertCandidates);

  const seenEdu = new Set<string>();
  const filteredEdu: CvEducation[] = [];

  const allRawEdu = [...(cv.education || []), ...movedDegreesFromCerts];

  for (const rawEdu of allRawEdu) {
    const edu: CvEducation = {
      degree: String(rawEdu?.degree || '').trim(),
      school: String(rawEdu?.school || '').trim(),
      period: String(rawEdu?.period || '').trim(),
      details: String(rawEdu?.details || '').trim(),
    };
    if (!edu.degree && !edu.school && !edu.period && !edu.details) continue;

    const isDegree = isAcademicDegreeEntry(edu);
    const eduAsCertCombined = [
      edu.degree,
      edu.school,
      edu.period ? `(${edu.period})` : '',
    ]
      .filter(Boolean)
      .join(' — ')
      .replace(' — (', ' (');

    const matchingCertIdx = extraCerts.findIndex((cert) => {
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
      return certificationsReferToSameCredential(eduAsCertCombined, cert);
    });

    if (matchingCertIdx >= 0) {
      if (!isDegree) {
        // Keep the most complete version between Education entry and Certification entry
        extraCerts = dedupeCertificationsKeepMostComplete([...extraCerts, eduAsCertCombined]);
        continue;
      }
    }

    if (!isDegree && options?.classifyShortCourses && isShortCourseOrCertificationEntry(edu)) {
      const parsed = parseCertificationEntry(eduAsCertCombined);
      const normalizedTitle = parsed.title || edu.degree;
      const normalizedIssuer =
        parsed.issuer || (edu.school && edu.school !== normalizedTitle ? edu.school : '');
      const normalizedDate = parsed.date || edu.period;
      const certText = formatCanonicalCertificationString({
        title: normalizedTitle,
        issuer: normalizedIssuer,
        date: normalizedDate,
      });
      extraCerts = dedupeCertificationsKeepMostComplete([...extraCerts, certText]);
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
    certifications: dedupeCertificationsKeepMostComplete(extraCerts),
    skills: dedupeStringListPreserveNumbers(cv.skills),
    languages: dedupeStringListPreserveNumbers(cv.languages),
    qualities: cv.qualities ? dedupeStringListPreserveNumbers(cv.qualities) : cv.qualities,
    interests: cv.interests ? dedupeStringListPreserveNumbers(cv.interests) : cv.interests,
  };
}

const FR_TEXT_MARKERS =
  /\b(avec|pour|dans|des|les|une|sur|chez|gestion|developpement|responsable|stage|experience|entreprise|societe|competences|francais|anglais|courant|bilingue|natif|debutant|elementaire|intermediaire|avance|ans|mois|depuis|en cours|aujourd hui|licence|bac|maitrise|projet|equipe|suivi|mise en place|realisation|formation|diplome|etudes|poste|activites|client|clients|vente|ventes|analyse|coordination|securite|hygiene|environnement|qualite|logistique|comptabilite|maintenance|chantier|exploitation|direction|superviseur|technicien|ingenieur|directeur|charge|attestation|certificat|janvier|fevrier|mars|avril|juin|juillet|aout|septembre|octobre|novembre|decembre)\b/gi;

const EN_TEXT_MARKERS =
  /\b(the|and|with|for|from|managed|developed|led|experience|work|skills|education|bachelor|master|degree|university|team|project|projects|present|current|fluent|native|english|years|months|responsible|implemented|designed|achieved|built|created|oversaw|sales|customer|clients|coordination|analysis|summary|supervisor|engineer|manager|director)\b/gi;

export function detectCvContentLanguage(cv?: Partial<CvData> | null): CvLanguage {
  if (!cv) return 'fr';

  const parts: string[] = [];
  if (cv.headline) parts.push(cv.headline);
  if (cv.summary) parts.push(cv.summary);
  for (const exp of cv.experiences || []) {
    if (exp.role) parts.push(exp.role);
    if (exp.period) parts.push(exp.period);
    if (Array.isArray(exp.highlights)) parts.push(...exp.highlights);
  }
  for (const edu of cv.education || []) {
    if (edu.degree) parts.push(edu.degree);
    if (edu.period) parts.push(edu.period);
    if (edu.details) parts.push(edu.details);
  }
  for (const proj of cv.projects || []) {
    if (proj.title) parts.push(proj.title);
    if (proj.period) parts.push(proj.period);
    if (proj.description) parts.push(proj.description);
  }
  if (Array.isArray(cv.skills)) parts.push(...cv.skills);
  if (Array.isArray(cv.qualities)) parts.push(...cv.qualities);
  if (Array.isArray(cv.certifications)) parts.push(...cv.certifications);
  if (Array.isArray(cv.languages)) parts.push(...cv.languages);
  if (Array.isArray(cv.interests)) parts.push(...cv.interests);

  const combined = parts.join(' ').trim();
  if (combined.length < 8) {
    return 'fr';
  }

  const frAccentHits = (combined.match(/[éèêëàâäçùûüôöîïœæ]/gi) || []).length;
  const ascii = combined
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, ' ');

  const frWordHits = (ascii.match(FR_TEXT_MARKERS) || []).length;
  const enWordHits = (ascii.match(EN_TEXT_MARKERS) || []).length;

  if (frAccentHits > 0 && frWordHits >= enWordHits) {
    return 'fr';
  }
  if (frWordHits > 0 && frWordHits >= enWordHits) {
    return 'fr';
  }
  if (enWordHits >= 3 && enWordHits > frWordHits * 2 && frAccentHits === 0) {
    return 'en';
  }
  return 'fr';
}

export function resolveEffectiveHeadingLanguage(cv?: Partial<CvData> | null): CvLanguage {
  if (!cv) return 'fr';
  if (cv.englishTranslationValidated === true) {
    return 'en';
  }
  if (cv.englishTranslationValidated === false) {
    return 'fr';
  }
  if (cv.cvFormat === 'canada' && cv.cvLanguage === 'fr') {
    return 'fr';
  }
  // If user switched cvFormat to Canada (EN) or International EN on a French CV without
  // validating English translation yet, keep headings in French until translation is validated.
  return detectCvContentLanguage(cv);
}

const UPPERCASE_ACRONYMS = new Set([
  'HSE',
  'QHSE',
  'QSE',
  'SST',
  'ISO',
  'PDF',
  'IT',
  'RH',
  'HR',
  'ATS',
  'PMP',
  'B2B',
  'B2C',
  'CEO',
  'CFO',
  'CTO',
  'COO',
  'CIO',
  'CMO',
  'CSO',
  'CHRO',
  'PDG',
  'DG',
  'DGA',
  'DRH',
  'DAF',
  'DSI',
  'RAF',
  'ERP',
  'SAP',
  'CRM',
  'SQL',
  'API',
  'AWS',
  'GCP',
  'KPI',
  'ROI',
  'RSE',
  'CSR',
  'QA',
  'QC',
  'BTP',
  'VRD',
  'GMAO',
  'CAO',
  'DAO',
  'PAO',
  'SIG',
  'GIS',
  'BIM',
  'MBA',
  'BBA',
  'BTS',
  'DUT',
  'CAP',
  'BEP',
  'BAC',
  'CFA',
  'CPA',
  'ACCA',
  'OSHA',
  'NEBOSH',
  'IOSH',
  'HACCP',
  'GMP',
  'BPF',
  'OHSAS',
  'IFRS',
  'GAAP',
  'AML',
  'KYC',
  'AI',
  'IA',
  'ML',
  'BI',
  'UI',
  'UX',
  'SEO',
  'SEA',
  'SEM',
  'SMM',
  'PR',
  'SVP',
  'VP',
  'AVP',
  'PM',
  'PO',
  'SM',
  'BA',
  'SA',
  'CNC',
  'PLC',
  'HVAC',
  'MEP',
  'BPO',
  'SLA',
  'OKR',
  'FMCG',
  'ONG',
  'NGO',
  'UN',
  'ONU',
  'WHO',
  'OMS',
  'CVC',
  'TV',
  'ITIL',
  'TOGAF',
  'PMI',
  'PRINCE2',
  'CCNA',
  'CCNP',
  'HTML',
  'CSS',
  'PHP',
  'JS',
  'TS',
  'CAD',
  'CAM',
  'VIP',
  'PMO',
  'SOP',
  'PPE',
  'EPI',
  'ATEX',
  'ICPE',
  'ADR',
  'IMDG',
  'IATA',
  'SCM',
  'WMS',
  'TMS',
  'MRR',
  'ARR',
  'LTV',
  'CAC',
  'HRIS',
  'SIRH',
  'GPEC',
  'ICT',
  'NTIC',
  'TIC',
  'LAN',
  'WAN',
  'VPN',
  'SOC',
  'SIEM',
  'GRC',
  'DPO',
  'RGPD',
  'GDPR',
  'HIPAA',
  'SOX',
  'ESG',
  'MS',
  'II',
  'III',
  'IV',
  'VI',
]);

const LOWERCASE_TITLE_JOINERS = new Set([
  'of',
  'and',
  'for',
  'in',
  'at',
  'to',
  'the',
  'with',
  'on',
  'by',
  'from',
  'or',
  'as',
  'de',
  'du',
  'des',
  'et',
  'en',
  'pour',
  'sur',
  'à',
  'au',
  'aux',
  'la',
  'le',
  'les',
  'd',
  'l',
]);

function isPreservedAcronymToken(tokenUpper: string): boolean {
  if (!tokenUpper) return false;
  if (UPPERCASE_ACRONYMS.has(tokenUpper)) return true;
  if (/^[A-Z]{1,4}\d+[A-Z0-9]*$/.test(tokenUpper)) return true;
  if (/^[A-Z]&[A-Z]$/.test(tokenUpper)) return true;
  // Pure consonant cluster (>=2 chars, e.g. BTP, SST, QHSE, RH, HR, PDF, VIP)
  if (/^[BCDFGHJKLMNPQRSTVWXZ]{2,5}$/.test(tokenUpper)) return true;
  return false;
}

/**
 * Converts ALL-CAPS job titles / headlines (e.g. "HSE SUPERVISOR", "SUPERVISEUR HSE")
 * into normal Title Case ("HSE Supervisor"), while keeping acronyms (HSE, ISO, PDF, etc.)
 * in uppercase and leaving already-mixed-case titles untouched.
 */
export function normalizeUppercaseJobTitleCase(raw: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';

  const letters = clean.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || [];
  if (letters.length === 0) return clean;

  const upperLetters = letters.filter((ch) => ch === ch.toUpperCase() && ch !== ch.toLowerCase());
  const isPredominantlyUppercase =
    upperLetters.length === letters.length ||
    (letters.length >= 6 && upperLetters.length / letters.length >= 0.85);

  if (!isPredominantlyUppercase) {
    return clean;
  }

  // Split preserving separators (spaces, slashes, hyphens, parentheses, commas, colons, apostrophes)
  const parts = clean.split(/(\s+|[/(),:–—\-’']+)/);
  let wordPos = 0;

  return parts
    .map((part, idx) => {
      if (!part || /^(\s+|[/(),:–—\-’']+)$/.test(part)) return part;

      const upper = part.toUpperCase();
      const lower = part.toLowerCase();

      if (isPreservedAcronymToken(upper)) {
        wordPos++;
        return upper;
      }

      // Check previous separator for resetting capitalization after '/', ':', '–', '—', '-'
      const prevSep = idx > 0 ? parts[idx - 1] : '';
      const afterBreak = wordPos === 0 || /[/:–—(\-]/.test(prevSep);

      if (!afterBreak && LOWERCASE_TITLE_JOINERS.has(lower)) {
        wordPos++;
        return lower;
      }

      wordPos++;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join('');
}
