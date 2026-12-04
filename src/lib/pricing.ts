import type {
  CommerceSettings,
  CurrencyCode,
  InterviewSettings,
  OfferItem,
  OfferKind,
} from '../types/cv';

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

export function resolveOfferKind(
  offer: Pick<OfferItem, 'id' | 'title' | 'offerKind' | 'includeCoverLetter' | 'includeInterviewPrep'>
): OfferKind {
  if (offer.offerKind) return offer.offerKind;
  const t = (offer.title || '').toLowerCase();
  const id = (offer.id || '').toLowerCase();
  if (
    id.includes('pack-complet') ||
    t.includes('pack complet') ||
    (offer.includeInterviewPrep && offer.includeCoverLetter)
  ) {
    return 'full_pack';
  }
  if (
    id.includes('lettre-seule') ||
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
    id.includes('recharge')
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
  return resolveOfferKind(offer) === 'full_pack' || Boolean(offer.includeInterviewPrep);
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
  return (
    offers.find((o) => o.active !== false && resolveOfferKind(o) === 'cv') ||
    offers.find((o) => resolveOfferKind(o) === 'cv') ||
    offers.find((o) => o.active !== false) ||
    offers[0]
  );
}

export function computePackSavings(
  offers: OfferItem[],
  targetPackOffer?: OfferItem,
  interviewSettings?: Pick<InterviewSettings, 'rechargePriceAmount'>
): number {
  const cvOffer =
    offers.find((o) => o.active !== false && resolveOfferKind(o) === 'cv') ||
    offers.find((o) => resolveOfferKind(o) === 'cv');
  const letterOffer =
    offers.find((o) => o.active !== false && resolveOfferKind(o) === 'cover_letter') ||
    offers.find((o) => resolveOfferKind(o) === 'cover_letter');
  const packOffer =
    targetPackOffer ||
    offers.find((o) => o.active !== false && resolveOfferKind(o) === 'pack') ||
    offers.find((o) => resolveOfferKind(o) === 'pack');

  if (!cvOffer || !letterOffer || !packOffer) return 0;

  const packKind = resolveOfferKind(packOffer);
  let separateValue = Number(cvOffer.priceAmount || 0) + Number(letterOffer.priceAmount || 0);

  if (packKind === 'full_pack' || packOffer.includeInterviewPrep) {
    const separateInterviewOffer = offers.find(
      (o) =>
        o.active !== false &&
        resolveOfferKind(o) === 'other' &&
        (o.title.toLowerCase().includes('entretien') || o.id.toLowerCase().includes('entretien'))
    );
    const interviewValue = separateInterviewOffer
      ? Number(separateInterviewOffer.priceAmount || 0)
      : Math.max(0, Number(interviewSettings?.rechargePriceAmount ?? 0));
    separateValue += interviewValue;
  }

  const savings = separateValue - Number(packOffer.priceAmount || 0);
  return savings > 0 ? Math.round(savings) : 0;
}

export function normalizePromoCode(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function isValidPromoCodeFormat(code: string): boolean {
  return /^[A-Z0-9_-]{2,40}$/.test(code);
}


