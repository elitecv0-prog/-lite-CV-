import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle2, Loader2, Tag, X } from 'lucide-react';
import { formatCurrencyAmount, isValidPromoCodeFormat, sanitizePromoDisplayCode } from '../lib/pricing';
import type { CommerceSettings, OfferItem, PromoQuoteResult } from '../types/cv';

export function getOrCreateGuestKey(): string {
  try {
    const existing = localStorage.getItem('elite_cv_guest_key');
    if (existing && existing.length >= 12) return existing;
    const generated = `gst_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('elite_cv_guest_key', generated);
    return generated;
  } catch {
    return `gst_${Date.now()}`;
  }
}

interface PromoCodeInputProps {
  offer?: OfferItem;
  commerce: CommerceSettings;
  activePromoCode: string;
  promoQuote: PromoQuoteResult | null;
  onQuoteChange: (code: string, quote: PromoQuoteResult | null) => void;
  user: User | null;
}

export const PromoCodeInput: React.FC<PromoCodeInputProps> = ({
  offer,
  commerce,
  activePromoCode,
  promoQuote,
  onQuoteChange,
  user,
}) => {
  const [inputCode, setInputCode] = useState(
    promoQuote?.valid && promoQuote.code ? promoQuote.code : activePromoCode || ''
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (promoQuote?.valid && promoQuote.code) {
      setInputCode(promoQuote.code);
    } else if (activePromoCode) {
      setInputCode(activePromoCode);
    }
  }, [activePromoCode, promoQuote?.valid, promoQuote?.code]);

  const handleApply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = sanitizePromoDisplayCode(inputCode);
    if (!cleaned) {
      setErrorMsg('Saisissez un code promo.');
      return;
    }
    if (!isValidPromoCodeFormat(cleaned)) {
      setErrorMsg('Le code promo doit contenir entre 1 et 60 caractères.');
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const resp = await fetch('/api/promo/validate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          code: cleaned,
          offerId: offer?.id,
          guestKey: getOrCreateGuestKey(),
        }),
      });
      const data = (await resp.json()) as PromoQuoteResult;
      if (!resp.ok || !data.valid) {
        setErrorMsg(data.error || 'Code promo invalide ou expiré.');
        return;
      }
      setInputCode(data.code);
      onQuoteChange(data.code, data);
    } catch {
      setErrorMsg('Impossible de vérifier ce code pour le moment. Réessayez.');
    } finally {
      setLoading(false);
    }
  };

  const handleClear = () => {
    setInputCode('');
    setErrorMsg('');
    onQuoteChange('', null);
  };

  const activeOfferQuote =
    promoQuote?.valid && offer && promoQuote.offerPrices?.[offer.id]
      ? promoQuote.offerPrices[offer.id]
      : promoQuote?.valid && offer && promoQuote.offerId === offer.id
      ? {
          normalPriceAmount: promoQuote.normalPriceAmount,
          appliedPriceAmount: promoQuote.appliedPriceAmount,
          discountAmount: promoQuote.discountAmount,
          applicable: true,
        }
      : null;

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A]">
          <Tag className="w-3.5 h-3.5 text-[#C9A24D]" />
          Code promo
        </span>
        {promoQuote?.valid && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer"
          >
            <X className="w-3 h-3" />
            Retirer
          </button>
        )}
      </div>

      <form onSubmit={handleApply} className="flex gap-2">
        <input
          type="text"
          value={inputCode}
          onChange={(e) => {
            setInputCode(e.target.value);
            if (errorMsg) setErrorMsg('');
          }}
          placeholder="Écrivez le mot de votre choix"
          maxLength={60}
          className="flex-1 min-w-0 rounded-md border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold tracking-wide text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
        />
        <button
          type="submit"
          disabled={loading}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-md bg-[#0F172A] hover:bg-[#1E293B] text-white px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 cursor-pointer"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Appliquer'}
        </button>
      </form>

      {errorMsg && (
        <p className="mt-2 text-xs font-medium text-[#9F1239]">{errorMsg}</p>
      )}

      {promoQuote?.valid && (
        <div className="mt-2.5 flex items-start gap-2 rounded-md border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-2 text-xs text-[#065F46]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#047857]" />
          <div className="min-w-0 flex-1">
            <div className="font-semibold">Code {promoQuote.code} appliqué</div>
            {offer && activeOfferQuote ? (
              activeOfferQuote.applicable ? (
                <div className="mt-0.5 font-mono-tabular">
                  <span className="line-through text-[#64748B] mr-2">
                    {formatCurrencyAmount(activeOfferQuote.normalPriceAmount, commerce.primaryCurrency)}
                  </span>
                  <span className="font-bold text-[#0F172A]">
                    {formatCurrencyAmount(activeOfferQuote.appliedPriceAmount, commerce.primaryCurrency)}
                  </span>
                  {activeOfferQuote.discountAmount > 0 && (
                    <span className="ml-2 text-[#047857] font-semibold">
                      (-{formatCurrencyAmount(activeOfferQuote.discountAmount, commerce.primaryCurrency)})
                    </span>
                  )}
                </div>
              ) : (
                <div className="mt-0.5 text-[#9F1239]">
                  Ce code ne s’applique pas à l’offre « {offer.title} ». Tarif normal maintenu.
                </div>
              )
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
