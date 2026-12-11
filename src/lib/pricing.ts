import type {
  CommerceSettings,
  CurrencyCode,
  InterviewSettings,
  OfferItem,
  OfferKind,
} from '../types/cv.ts';

export function formatCurrencyAmount(amount: number, currency: CurrencyCode): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  if (currency === 'FCFA') {
    const rounded = Math.round(safeAmount);
    const spaced = String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${spaced} FCFA`;
  }
  const formatted = safeAmount.toLocaleString('fr-FR', {
    minimumFractionDigits: Number.isInteger(safeAmount) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currency === 'EUR' ? `${formatted} €` : `${formatted} $`;
}

export function convertCurrency(
  amountInPrimary: number,
  primary: CurrencyCode,
  target: CurrencyCode,
  fcfaPerEur: number,
  fcfaPerUsd: number
): number {
  if (primary === target) return amountInPrimary;
  const eurRate = fcfaPerEur > 0 ? fcfaPerEur : 655.957;
  const usdRate = fcfaPerUsd > 0 ? fcfaPerUsd : 600;

  // Convert primary -> FCFA
  let inFcfa = amountInPrimary;
  if (primary === 'EUR') inFcfa = amountInPrimary * eurRate;
  if (primary === 'USD') inFcfa = amountInPrimary * usdRate;

  // Convert FCFA -> target
  if (target === 'FCFA') return Math.round(inFcfa);
  if (target === 'EUR') return inFcfa / eurRate;
  return inFcfa / usdRate;
}

export function getOfferPriceDisplay(
  priceAmount: number,
  commerce: CommerceSettings
): { primaryText: string; secondaryText: string } {
  const primaryText = formatCurrencyAmount(priceAmount, commerce.primaryCurrency);
  const others = (commerce.secondaryCurrencies || []).filter(
    (c) => c !== commerce.primaryCurrency
  );
  if (others.length === 0) {
    return { primaryText, secondaryText: '' };
  }
  const parts = others.map((c) => {
    const converted = convertCurrency(
      priceAmount,
      commerce.primaryCurrency,
      c,
      commerce.fcfaPerEur,
      commerce.fcfaPerUsd
    );
    return `env. ${formatCurrencyAmount(converted, c)}`;
  });
  return {
    primaryText,
    secondaryText: parts.join(' · '),
  };
}

export function buildWhatsAppUrl(rawPhone: string, message: string): string {
  const digits = (rawPhone || '+2290154115223').replace(/[^0-9]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export const CANONICAL_TO_LEGACY_OFFER_IDS: Record<string, string[]> = {
  lettre_seule: ['offer-lettre-seule'],
  cv_seul: ['offer-cv-seul'],
  cv_adaptation: ['offer-cv-adaptation'],
  pack_cv_lettre: ['offer-pack-cv-lettre'],
  pack_complet: ['offer-pack-complet'],
  preparation_entretien: ['interview_prep'],
  cv_anglais: [],
  recharge_adaptations: [],
  recharge_evaluations: [],
};

export const LEGACY_TO_CANONICAL_OFFER_ID: Record<string, string> = {
  'offer-lettre-seule': 'lettre_seule',
  'offer-cv-seul': 'cv_seul',
  'offer-cv-adaptation': 'cv_adaptation',
  'offer-pack-cv-lettre': 'pack_cv_lettre',
  'offer-pack-complet': 'pack_complet',
};

export function getEquivalentOfferIds(offerId: string): string[] {
  const clean = String(offerId || '').trim();
  if (!clean) return [];
  const canonical = LEGACY_TO_CANONICAL_OFFER_ID[clean] || clean;
  const legacies = CANONICAL_TO_LEGACY_OFFER_IDS[canonical] || [];
  return Array.from(new Set([clean, canonical, ...legacies]));
}

export function findOfferByIdOrAlias(offers: OfferItem[], offerId?: string): OfferItem | undefined {
  if (!offerId) return undefined;
  const exact = offers.find((o) => o.id === offerId);
  if (exact) return exact;
  const equivalents = getEquivalentOfferIds(offerId);
  return offers.find((o) => equivalents.includes(o.id));
}

export function isOfferArchived(offer?: Pick<OfferItem, 'archived'> | null): boolean {
  return Boolean(offer?.archived);
}

export function isClientVisibleOffer(
  offer?: Pick<OfferItem, 'active' | 'archived'> | null
): boolean {
  return Boolean(offer && offer.active !== false && !offer.archived);
}

export function isRechargeOffer(
  offer?: Pick<OfferItem, 'id' | 'title' | 'offerKind'> | null
): boolean {
  if (!offer) return false;
  const id = (offer.id || '').toLowerCase();
  const title = (offer.title || '').toLowerCase();
  return (
    id === 'recharge_adaptations' ||
    id === 'recharge_evaluations' ||
    id.includes('recharge') ||
    title.includes('recharge')
  );
}

export function mergeMissingDefaultOffers(
  persistedOffers: OfferItem[],
  defaultOffers: OfferItem[],
  deletedDefaultIds: string[] = []
): OfferItem[] {
  const deletedSet = new Set<string>();
  deletedDefaultIds.forEach((raw) => {
    getEquivalentOfferIds(raw).forEach((eq) => deletedSet.add(eq));
  });

  const existingIds = new Set(persistedOffers.map((o) => o.id));
  const missingDefaults = defaultOffers.filter((def) => {
    const equiv = getEquivalentOfferIds(def.id);
    if (equiv.some((id) => existingIds.has(id))) return false;
    if (equiv.some((id) => deletedSet.has(id))) return false;
    return true;
  });

  const merged = [...persistedOffers, ...missingDefaults];
  merged.sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
  return merged;
}

export function getMissingDefaultOffersForRecovery(
  persistedOffers: OfferItem[],
  defaultOffers: OfferItem[]
): OfferItem[] {
  const existingIds = new Set(persistedOffers.map((o) => o.id));
  return defaultOffers.filter((def) => {
    const equiv = getEquivalentOfferIds(def.id);
    return !equiv.some((id) => existingIds.has(id));
  });
}

function normalizeOfferText(value?: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isStandaloneAdaptationOffer(
  offer?: Pick<OfferItem, 'id' | 'title'> | null
): boolean {
  if (!offer) return false;
  const id = normalizeOfferText(offer.id);
  const title = normalizeOfferText(offer.title);
  if (title.includes('pack') || id.includes('pack') || title.includes('lettre')) {
    return false;
  }
  const hasCv = /\bcv\b/.test(title) || id.includes('cv');
  const hasAdapt = title.includes('adaptation') || id.includes('adaptation');
  return hasAdapt && !hasCv && !title.includes('recharge') && !id.includes('recharge');
}

export function isSimpleStandaloneOffer(
  offer?: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  > | null
): boolean {
  if (!offer) return false;
  if (isRechargeOffer(offer)) return true;
  if (isStandaloneAdaptationOffer(offer)) return true;

  const id = normalizeOfferText(offer.id);
  const title = normalizeOfferText(offer.title);

  if (title.includes('pack') || id.includes('pack')) return false;
  if (/\bcv\b/.test(title) && title.includes('lettre')) return false;

  if (
    id === 'lettre_seule' ||
    id === 'offer-lettre-seule' ||
    (title.includes('lettre') && !/\bcv\b/.test(title))
  ) {
    return true;
  }
  if (
    id === 'cv_seul' ||
    id === 'offer-cv-seul' ||
    title === 'cv seul'
  ) {
    return true;
  }
  if (
    id === 'cv_adaptation' ||
    id === 'offer-cv-adaptation' ||
    (/\bcv\b/.test(title) && title.includes('adaptation'))
  ) {
    return true;
  }
  if (
    id === 'preparation_entretien' ||
    id === 'interview_prep' ||
    (title.includes('entretien') && !/\bcv\b/.test(title))
  ) {
    return true;
  }
  if (
    id === 'cv_anglais' ||
    id.includes('english') ||
    id.includes('anglais') ||
    (/\bcv\b/.test(title) && title.includes('anglais'))
  ) {
    return true;
  }
  return false;
}

export function sanitizeOfferRecord<T extends OfferItem>(rawOffer: T): T {
  const {
    normalPriceAmount: _legacyNormal,
    referencePriceAmount: _legacyRefAmt,
    referencePrice: _legacyRef,
    oldPrice: _legacyOld,
    oldPriceAmount: _legacyOldAmt,
    compareAtPrice: _legacyCompare,
    prixNormal: _legacyPrixNormal,
    prixReference: _legacyPrixRef,
    savingsAmount: _legacySavings,
    economie: _legacyEconomie,
    ...rest
  } = rawOffer as T & Record<string, unknown>;

  const cleaned = { ...rest } as T;
  const resolvedKind = resolveOfferKind(cleaned);

  if (isStandaloneAdaptationOffer(cleaned)) {
    cleaned.offerKind = 'other';
    cleaned.includeCoverLetter = false;
    cleaned.includeInterviewPrep = false;
    cleaned.includeAdaptations = true;
    delete cleaned.badgeLabel;
    return cleaned;
  }

  if (resolvedKind !== 'pack' && resolvedKind !== 'full_pack') {
    if (cleaned.offerKind === 'pack' || cleaned.offerKind === 'full_pack') {
      cleaned.offerKind = resolvedKind;
    }
    if (resolvedKind !== 'cover_letter') {
      cleaned.includeCoverLetter = false;
    }
    delete cleaned.badgeLabel;
  } else if (typeof cleaned.badgeLabel === 'string') {
    const normBadge = normalizeOfferText(cleaned.badgeLabel);
    if (!normBadge || normBadge.includes('economis')) {
      delete cleaned.badgeLabel;
    }
  }

  return cleaned;
}

export function resolveOfferKind(
  offer: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  >
): OfferKind {
  const t = normalizeOfferText(offer.title);
  const id = normalizeOfferText(offer.id);

  // Guard simple / standalone offers against legacy misclassifications in Firestore
  if (isStandaloneAdaptationOffer(offer) || isRechargeOffer(offer)) {
    return 'other';
  }
  if (
    id === 'preparation_entretien' ||
    id === 'interview_prep' ||
    (t.includes('entretien') && !/\bcv\b/.test(t) && !t.includes('pack') && !t.includes('lettre'))
  ) {
    return 'other';
  }
  if (
    id === 'lettre_seule' ||
    id === 'offer-lettre-seule' ||
    (t.includes('lettre') && !/\bcv\b/.test(t) && !t.includes('pack'))
  ) {
    return 'cover_letter';
  }
  if (
    id === 'cv_anglais' ||
    id.includes('english') ||
    id.includes('anglais') ||
    (/\bcv\b/.test(t) && t.includes('anglais') && !t.includes('pack') && !t.includes('lettre'))
  ) {
    return 'english_cv';
  }
  if (
    id === 'cv_adaptation' ||
    id === 'offer-cv-adaptation' ||
    (/\bcv\b/.test(t) && t.includes('adaptation') && !t.includes('pack') && !t.includes('lettre'))
  ) {
    return 'cv';
  }
  if (id === 'cv_seul' || id === 'offer-cv-seul' || t === 'cv seul') {
    return 'cv';
  }

  if (offer.offerKind) return offer.offerKind;
  if (
    id.includes('pack-complet') ||
    id.includes('pack_complet') ||
    t.includes('pack complet') ||
    (offer.includeInterviewPrep && offer.includeCoverLetter)
  ) {
    return 'full_pack';
  }
  if (t.includes('pack') || (/\bcv\b/.test(t) && t.includes('lettre')) || offer.includeCoverLetter) {
    return 'pack';
  }
  if (
    t.includes('entretien') ||
    t.includes('recharge') ||
    (t.includes('adaptation') && !/\bcv\b/.test(t)) ||
    id.includes('entretien') ||
    id.includes('recharge') ||
    id.includes('evaluation') ||
    (id.includes('adaptation') && !id.includes('cv'))
  ) {
    return 'other';
  }
  return 'cv';
}

export function isPackOffer(
  offer?: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  > | null
): boolean {
  if (!offer) return false;
  if (isSimpleStandaloneOffer(offer)) return false;
  const kind = resolveOfferKind(offer);
  if (kind !== 'pack' && kind !== 'full_pack') return false;
  const t = normalizeOfferText(offer.title);
  const includesMultipleSeparateItems =
    Boolean(offer.includeCoverLetter) ||
    Boolean(offer.includeInterviewPrep) ||
    (/\bcv\b/.test(t) && t.includes('lettre')) ||
    t.includes('pack complet');
  return includesMultipleSeparateItems;
}

export function isPackWithCoverLetter(
  offer?: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  > | null
): boolean {
  if (!offer) return false;
  if (!isPackOffer(offer)) return false;
  const kind = resolveOfferKind(offer);
  return kind === 'pack' || kind === 'full_pack';
}

export function isFullPackOffer(
  offer?: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  > | null
): boolean {
  if (!offer) return false;
  if (isSimpleStandaloneOffer(offer)) return false;
  return (
    resolveOfferKind(offer) === 'full_pack' ||
    (Boolean(offer.includeInterviewPrep) && Boolean(offer.includeCoverLetter))
  );
}

export function isStandaloneInterviewOffer(
  offer?: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  > | null
): boolean {
  if (!offer) return false;
  if (isPackOffer(offer) || isRechargeOffer(offer) || isStandaloneAdaptationOffer(offer)) {
    return false;
  }
  const id = normalizeOfferText(offer.id);
  const title = normalizeOfferText(offer.title);
  return (
    id === 'preparation_entretien' ||
    id === 'interview_prep' ||
    Boolean(offer.includeInterviewPrep) ||
    (title.includes('entretien') && !/\bcv\b/.test(title))
  );
}

export function isCvAdaptationOffer(
  offer?: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeAdaptations' | 'includeEnglishCv'
  > | null
): boolean {
  if (!offer) return false;
  if (isPackOffer(offer) || isRechargeOffer(offer)) return false;
  const id = normalizeOfferText(offer.id);
  const title = normalizeOfferText(offer.title);
  return (
    id === 'cv_adaptation' ||
    id === 'offer-cv-adaptation' ||
    (/\bcv\b/.test(title) && title.includes('adaptation') && !title.includes('lettre'))
  );
}

export function isEnglishCvOffer(
  offer?: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  > | null
): boolean {
  if (!offer) return false;
  return resolveOfferKind(offer) === 'english_cv' || offer.id === 'cv_anglais' || Boolean(offer.includeEnglishCv);
}

export function getOfferBadgeLabel(offer: OfferItem): string {
  // Never display any badge (nor any "Économisez" label) on simple/non-pack offers
  if (!isPackOffer(offer)) {
    return '';
  }
  if (typeof offer.badgeLabel === 'string' && offer.badgeLabel.trim()) {
    const trimmed = offer.badgeLabel.trim();
    const norm = normalizeOfferText(trimmed);
    // "Économisez ..." is always computed dynamically from separate items, never hardcoded
    if (norm.includes('economis')) {
      return '';
    }
    return trimmed;
  }
  if (resolveOfferKind(offer) === 'full_pack') {
    return 'Le plus complet';
  }
  return '';
}

export function getDefaultCvOffer(offers: OfferItem[]): OfferItem | undefined {
  const nonArchived = offers.filter((o) => !o.archived);
  return (
    nonArchived.find(
      (o) =>
        o.active !== false &&
        (o.id === 'cv_seul' || o.id === 'offer-cv-seul')
    ) ||
    nonArchived.find(
      (o) => o.active !== false && resolveOfferKind(o) === 'cv' && !isCvAdaptationOffer(o)
    ) ||
    nonArchived.find((o) => o.active !== false && resolveOfferKind(o) === 'cv') ||
    nonArchived.find((o) => resolveOfferKind(o) === 'cv' && !isCvAdaptationOffer(o)) ||
    nonArchived.find((o) => resolveOfferKind(o) === 'cv') ||
    nonArchived.find((o) => o.active !== false && !isRechargeOffer(o) && resolveOfferKind(o) !== 'cover_letter') ||
    nonArchived.find((o) => o.active !== false) ||
    nonArchived[0] ||
    offers[0]
  );
}

export interface PackPricingDetails {
  isPack: boolean;
  normalPriceAmount: number;
  packPriceAmount: number;
  savingsAmount: number;
}

export function computePackPricing(
  offers: OfferItem[],
  targetPackOffer?: OfferItem,
  interviewSettings?: Pick<InterviewSettings, 'rechargePriceAmount'>
): PackPricingDetails {
  const visiblePool = offers.filter((o) => !o.archived);
  const packOffer =
    targetPackOffer ||
    visiblePool.find((o) => o.active !== false && isPackOffer(o) && resolveOfferKind(o) === 'pack') ||
    visiblePool.find((o) => isPackOffer(o) && resolveOfferKind(o) === 'pack');

  if (!packOffer) {
    return {
      isPack: false,
      normalPriceAmount: 0,
      packPriceAmount: 0,
      savingsAmount: 0,
    };
  }

  const packPriceAmount = Math.max(0, Math.round(Number(packOffer.priceAmount || 0)));
  if (!isPackOffer(packOffer)) {
    return {
      isPack: false,
      normalPriceAmount: packPriceAmount,
      packPriceAmount,
      savingsAmount: 0,
    };
  }

  const cvOffer =
    visiblePool.find(
      (o) => o.active !== false && (o.id === 'cv_seul' || o.id === 'offer-cv-seul')
    ) ||
    visiblePool.find(
      (o) => o.active !== false && resolveOfferKind(o) === 'cv' && !isCvAdaptationOffer(o)
    ) ||
    visiblePool.find((o) => (o.id === 'cv_seul' || o.id === 'offer-cv-seul')) ||
    visiblePool.find((o) => resolveOfferKind(o) === 'cv' && !isCvAdaptationOffer(o)) ||
    visiblePool.find((o) => resolveOfferKind(o) === 'cv');
  const letterOffer =
    visiblePool.find((o) => o.active !== false && resolveOfferKind(o) === 'cover_letter') ||
    visiblePool.find((o) => resolveOfferKind(o) === 'cover_letter');

  if (!cvOffer || !letterOffer) {
    return {
      isPack: true,
      normalPriceAmount: packPriceAmount,
      packPriceAmount,
      savingsAmount: 0,
    };
  }

  let separateValue = Number(cvOffer.priceAmount || 0) + Number(letterOffer.priceAmount || 0);

  if (isFullPackOffer(packOffer)) {
    const standaloneInterviewOffer =
      visiblePool.find((o) => o.active !== false && isStandaloneInterviewOffer(o)) ||
      visiblePool.find((o) => isStandaloneInterviewOffer(o));
    const fallbackRechargeInterviewOffer =
      visiblePool.find(
        (o) =>
          o.active !== false &&
          resolveOfferKind(o) === 'other' &&
          (o.id === 'recharge_evaluations' ||
            o.title.toLowerCase().includes('entretien') ||
            o.id.toLowerCase().includes('entretien') ||
            o.id.toLowerCase().includes('evaluation'))
      ) ||
      visiblePool.find(
        (o) =>
          o.id === 'recharge_evaluations' ||
          o.id.toLowerCase().includes('evaluation')
      );
    const interviewValue = standaloneInterviewOffer
      ? Number(standaloneInterviewOffer.priceAmount || 0)
      : fallbackRechargeInterviewOffer
      ? Number(fallbackRechargeInterviewOffer.priceAmount || 0)
      : Math.max(0, Number(interviewSettings?.rechargePriceAmount ?? 0));
    separateValue += interviewValue;
  }

  const normalPriceAmount = Math.max(0, Math.round(separateValue));
  const rawSavings = normalPriceAmount - packPriceAmount;
  return {
    isPack: true,
    normalPriceAmount,
    packPriceAmount,
    savingsAmount: rawSavings > 0 ? Math.round(rawSavings) : 0,
  };
}

export function computePackSavings(
  offers: OfferItem[],
  targetPackOffer?: OfferItem,
  interviewSettings?: Pick<InterviewSettings, 'rechargePriceAmount'>
): number {
  return computePackPricing(offers, targetPackOffer, interviewSettings).savingsAmount;
}

const DUPLICATE_STOP_WORDS = new Set([
  'seul',
  'seule',
  'seuls',
  'seules',
  'pack',
  'offre',
  'de',
  'du',
  'des',
  'la',
  'le',
  'les',
  'l',
  'd',
  'a',
  'au',
  'aux',
  'et',
  'pour',
  'avec',
  'en',
  'un',
  'une',
]);

function normalizeOfferCoreTokens(title: string): string[] {
  const cleaned = String(title || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[+&/]+/g, ' ')
    .replace(/['’\-_.,:;()]+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim();
  if (!cleaned) return [];
  const rawTokens = cleaned.split(/\s+/).filter(Boolean);
  const filtered = rawTokens
    .filter((tok) => !DUPLICATE_STOP_WORDS.has(tok))
    .map((tok) => (tok.length > 3 && tok.endsWith('s') ? tok.slice(0, -1) : tok));
  return filtered.length > 0 ? filtered : rawTokens;
}

function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function arePotentialDuplicateOffers(a: OfferItem, b: OfferItem): boolean {
  if (!a || !b || a.id === b.id) return false;
  if (Math.round(Number(a.priceAmount || 0)) !== Math.round(Number(b.priceAmount || 0))) {
    return false;
  }

  const tokensA = normalizeOfferCoreTokens(a.title);
  const tokensB = normalizeOfferCoreTokens(b.title);
  if (tokensA.length === 0 || tokensB.length === 0) return false;

  const strA = tokensA.join(' ');
  const strB = tokensB.join(' ');
  if (strA === strB) return true;

  const setA = new Set(tokensA);
  const setB = new Set(tokensB);
  let sharedCount = 0;
  setA.forEach((tok) => {
    if (setB.has(tok)) sharedCount += 1;
  });

  if (sharedCount > 0) {
    const unionCount = new Set([...tokensA, ...tokensB]).size;
    const minLen = Math.min(setA.size, setB.size);
    const jaccard = unionCount > 0 ? sharedCount / unionCount : 0;
    const overlap = minLen > 0 ? sharedCount / minLen : 0;
    if (overlap >= 0.8 && jaccard >= 0.65) {
      return true;
    }
  }

  const maxLen = Math.max(strA.length, strB.length);
  if (maxLen >= 5) {
    const dist = levenshteinDistance(strA, strB);
    if (1 - dist / maxLen >= 0.82) {
      return true;
    }
  }

  return false;
}

export interface DuplicateOfferGroup {
  key: string;
  priceAmount: number;
  offers: OfferItem[];
}

export function detectPotentialDuplicateOffers(offers: OfferItem[]): {
  groups: DuplicateOfferGroup[];
  duplicateOfferIds: Set<string>;
} {
  const pool = offers.filter((o) => !o.archived);
  const adj = new Map<string, Set<string>>();
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      if (arePotentialDuplicateOffers(pool[i], pool[j])) {
        if (!adj.has(pool[i].id)) adj.set(pool[i].id, new Set());
        if (!adj.has(pool[j].id)) adj.set(pool[j].id, new Set());
        adj.get(pool[i].id)!.add(pool[j].id);
        adj.get(pool[j].id)!.add(pool[i].id);
      }
    }
  }

  const visited = new Set<string>();
  const groups: DuplicateOfferGroup[] = [];
  const duplicateOfferIds = new Set<string>();
  const byId = new Map(pool.map((o) => [o.id, o]));

  for (const offer of pool) {
    if (visited.has(offer.id) || !adj.has(offer.id)) continue;
    const component: OfferItem[] = [];
    const queue = [offer.id];
    visited.add(offer.id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      const item = byId.get(cur);
      if (item) {
        component.push(item);
        duplicateOfferIds.add(item.id);
      }
      adj.get(cur)?.forEach((nbr) => {
        if (!visited.has(nbr)) {
          visited.add(nbr);
          queue.push(nbr);
        }
      });
    }
    if (component.length > 1) {
      component.sort((x, y) => (x.sortOrder || 0) - (y.sortOrder || 0));
      groups.push({
        key: component.map((c) => c.id).join('__'),
        priceAmount: Math.round(Number(component[0]?.priceAmount || 0)),
        offers: component,
      });
    }
  }

  return { groups, duplicateOfferIds };
}

export function sanitizePromoDisplayCode(raw: string): string {
  return String(raw || '').trim();
}

export function normalizePromoCode(raw: string): string {
  return String(raw || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

export function isValidPromoCodeFormat(code: string): boolean {
  const trimmed = sanitizePromoDisplayCode(code);
  return trimmed.length >= 1 && trimmed.length <= 60;
}


