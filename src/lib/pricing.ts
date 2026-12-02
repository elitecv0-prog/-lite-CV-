import { CommerceSettings, CurrencyCode } from '../types/cv';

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
