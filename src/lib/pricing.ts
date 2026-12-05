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
  pack_cv_lettre: ['offer-pack-cv-lettre'],
  pack_complet: ['offer-pack-complet'],
  cv_anglais: [],
  recharge_adaptations: [],
  recharge_evaluations: [],
};

export const LEGACY_TO_CANONICAL_OFFER_ID: Record<string, string> = {
  'offer-lettre-seule': 'lettre_seule',
  'offer-cv-seul': 'cv_seul',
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

export function resolveOfferKind(
  offer: Pick<
    OfferItem,
    'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep' | 'includeEnglishCv'
  >
): OfferKind {
  if (offer.offerKind) return offer.offerKind;
  const t = (offer.title || '').toLowerCase();
  const id = (offer.id || '').toLowerCase();
  if (
    id.includes('pack-complet') ||
    id.includes('pack_complet') ||
    t.includes('pack complet') ||
    (offer.includeInterviewPrep && offer.includeCoverLetter)
  ) {
    return 'full_pack';
  }
  if (
    id === 'cv_anglais' ||
    id.includes('english') ||
    id.includes('anglais') ||
    (t.includes('anglais') && t.includes('cv'))
  ) {
    return 'english_cv';
  }
  if (
    id.includes('lettre-seule') ||
    id.includes('lettre_seule') ||
    (t.includes('lettre') && !t.includes('cv') && !t.includes('pack'))
  ) {
    return 'cover_letter';
  }
  if (offer.includeCoverLetter || t.includes('pack') || (t.includes('cv') && t.includes('lettre'))) {
    return 'pack';
  }
  if (
    t.includes('entretien') ||
    t.includes('recharge') ||
    id.includes('entretien') ||
    id.includes('recharge') ||
    id.includes('evaluation')
  ) {
    return 'other';
  }
  return 'cv';
}

export function isPackWithCoverLetter(
  offer?: Pick<OfferItem, 'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep'> | null
): boolean {
  if (!offer) return false;
  const kind = resolveOfferKind(offer);
  return kind === 'pack' || kind === 'full_pack' || Boolean(offer.includeCoverLetter);
}

export function isFullPackOffer(
  offer?: Pick<OfferItem, 'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep'> | null
): boolean {
  if (!offer) return false;
  return resolveOfferKind(offer) === 'full_pack' || (Boolean(offer.includeInterviewPrep) && Boolean(offer.includeCoverLetter));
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
  if (typeof offer.badgeLabel === 'string' && offer.badgeLabel.trim()) {
    return offer.badgeLabel.trim();
  }
  if (resolveOfferKind(offer) === 'full_pack') {
    return 'Le plus complet';
  }
  return '';
}

export function getDefaultCvOffer(offers: OfferItem[]): OfferItem | undefined {
  const nonArchived = offers.filter((o) => !o.archived);
  return (
    nonArchived.find((o) => o.active !== false && resolveOfferKind(o) === 'cv') ||
    nonArchived.find((o) => resolveOfferKind(o) === 'cv') ||
    nonArchived.find((o) => o.active !== false && !isRechargeOffer(o) && resolveOfferKind(o) !== 'cover_letter') ||
    nonArchived.find((o) => o.active !== false) ||
    nonArchived[0] ||
    offers[0]
  );
}

export function computePackSavings(
  offers: OfferItem[],
  targetPackOffer?: OfferItem,
  interviewSettings?: Pick<InterviewSettings, 'rechargePriceAmount'>
): number {
  const visiblePool = offers.filter((o) => !o.archived);
  const cvOffer =
    visiblePool.find((o) => o.active !== false && resolveOfferKind(o) === 'cv') ||
    visiblePool.find((o) => resolveOfferKind(o) === 'cv');
  const letterOffer =
    visiblePool.find((o) => o.active !== false && resolveOfferKind(o) === 'cover_letter') ||
    visiblePool.find((o) => resolveOfferKind(o) === 'cover_letter');
  const packOffer =
    targetPackOffer ||
    visiblePool.find((o) => o.active !== false && resolveOfferKind(o) === 'pack') ||
    visiblePool.find((o) => resolveOfferKind(o) === 'pack');

  if (!cvOffer || !letterOffer || !packOffer) return 0;

  const packKind = resolveOfferKind(packOffer);
  let separateValue = Number(cvOffer.priceAmount || 0) + Number(letterOffer.priceAmount || 0);

  if (packKind === 'full_pack' || (packOffer.includeInterviewPrep && packOffer.includeCoverLetter)) {
    const separateInterviewOffer = visiblePool.find(
      (o) =>
        o.active !== false &&
        resolveOfferKind(o) === 'other' &&
        (o.id === 'recharge_evaluations' ||
          o.title.toLowerCase().includes('entretien') ||
          o.id.toLowerCase().includes('entretien') ||
          o.id.toLowerCase().includes('evaluation'))
    );
    const interviewValue = separateInterviewOffer
      ? Number(separateInterviewOffer.priceAmount || 0)
      : Math.max(0, Number(interviewSettings?.rechargePriceAmount ?? 0));
    separateValue += interviewValue;
  }

  const savings = separateValue - Number(packOffer.priceAmount || 0);
  return savings > 0 ? Math.round(savings) : 0;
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


