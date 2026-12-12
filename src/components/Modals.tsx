import React, { useRef, useState } from 'react';
import {
  Check,
  ClipboardPaste,
  Copy,
  FileUp,
  Loader2,
  LogOut,
  MessageCircle,
  MessageSquare,
  PenLine,
  RotateCcw,
  Share2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  loginWithEmail,
  logoutUser,
  registerWithEmail,
  sendPasswordResetFr,
  signInWithGoogleSmart,
  translateAuthErrorFr,
} from '../lib/auth';
import { APP_VERSION } from '../lib/appVersion';
import {
  deduplicateEducationAndCertifications,
  stripImportedBulletPrefix,
} from '../lib/cvContentRules';
import { normalizeCvFontSize } from '../lib/cvDensity';
import { fileToBase64 } from '../lib/exportCv';
import {
  buildWhatsAppUrl,
  computePackPricing,
  formatCurrencyAmount,
  getOfferBadgeLabel,
  getOfferPriceDisplay,
  isFullPackOffer,
} from '../lib/pricing';
import { isPrivateLinkInvalidOrExpired } from '../lib/privateLinks';
import {
  CommerceSettings,
  CvData,
  HomeSettings,
  InterviewSettings,
  OfferItem,
  PrivateLinkDoc,
  PromoQuoteResult,
  UserCvDoc,
} from '../types/cv';
import { BrandLogo } from './BrandLogo';
import { ImportVerificationPanel } from './ImportVerificationPanel';
import { getOrCreateGuestKey, PromoCodeInput } from './PromoCodeInput';

/* -------------------- PRICING MODAL -------------------- */
export const PricingModal: React.FC<{
  open: boolean;
  offers: OfferItem[];
  commerce: CommerceSettings;
  interviewSettings?: InterviewSettings;
  promoQuote?: PromoQuoteResult | null;
  onClose: () => void;
  onChooseOffer: (offer: OfferItem) => void;
}> = ({ open, offers, commerce, interviewSettings, promoQuote, onClose, onChooseOffer }) => {
  if (!open) return null;
  const activeOffers = offers.filter((o) => o.active !== false && !o.archived);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-7 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] font-display">
              Tarifs & Offres
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Aperçu gratuit avec filigrane · Paiement uniquement au téléchargement.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {promoQuote?.valid && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
            Code promo {promoQuote.code} appliqué sur les offres éligibles ci-dessous.
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {activeOffers.map((offer) => {
            const fullPack = isFullPackOffer(offer);
            const badgeLabel = getOfferBadgeLabel(offer);
            const packPricing = computePackPricing(activeOffers, offer, interviewSettings);
            const offerPromo =
              promoQuote?.valid && promoQuote.offerPrices?.[offer.id]?.applicable
                ? promoQuote.offerPrices[offer.id]
                : null;
            const effectiveAmount = offerPromo ? offerPromo.appliedPriceAmount : offer.priceAmount;
            const priceDisplay = getOfferPriceDisplay(effectiveAmount, commerce);
            const hasPromoDiscount = Boolean(
              offerPromo && offerPromo.appliedPriceAmount < offerPromo.normalPriceAmount
            );

            // Seuls les packs gardent le prix normal barré (somme des éléments) et le badge « Économisez »
            const packNormalReference = packPricing.isPack
              ? packPricing.normalPriceAmount
              : offerPromo?.normalPriceAmount ?? offer.priceAmount;
            const packSavingsAmount = packPricing.isPack
              ? Math.max(0, Math.round(packPricing.normalPriceAmount - effectiveAmount))
              : 0;
            const showPackSavings =
              packPricing.isPack && packPricing.savingsAmount > 0 && packSavingsAmount > 0;
            const showCrossedOutPrice =
              showPackSavings || (!packPricing.isPack && hasPromoDiscount);
            const crossedOutDisplay = showCrossedOutPrice
              ? getOfferPriceDisplay(
                  showPackSavings ? packNormalReference : offerPromo!.normalPriceAmount,
                  commerce
                )
              : null;

            return (
              <div
                key={offer.id}
                className={`rounded-xl border p-5 flex flex-col justify-between transition-all duration-200 ${
                  fullPack
                    ? 'border-[#C9A24D] ring-1 ring-[#C9A24D]/45 bg-gradient-to-b from-[#FFFDF7] to-[#F8FAFC] shadow-md'
                    : 'border-slate-200/90 hover:border-[#C9A24D]/70 bg-[#F8FAFC]/80 shadow-xs'
                }`}
              >
                <div>
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3">
                    <div className="w-full sm:w-auto sm:min-w-0 sm:flex-1">
                      {badgeLabel && (
                        <span className="mb-1.5 inline-flex items-center gap-1 rounded-md bg-[#0F172A] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#E2C275]">
                          <Sparkles className="w-3 h-3" />
                          {badgeLabel}
                        </span>
                      )}
                      <h3 className="text-base font-bold text-[#0F172A] font-display break-words">
                        {offer.title}
                      </h3>
                      {showPackSavings && (
                        <p className="mt-1 inline-block rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700 font-mono-tabular">
                          Économisez {formatCurrencyAmount(packSavingsAmount, commerce.primaryCurrency)}
                        </p>
                      )}
                    </div>
                    <div className="w-full sm:w-auto text-left sm:text-right sm:shrink-0 pt-0.5 sm:pt-0">
                      {crossedOutDisplay && (
                        <span className="block text-xs line-through text-[#94A3B8] font-mono-tabular">
                          {crossedOutDisplay.primaryText}
                        </span>
                      )}
                      <span className="block text-base sm:text-lg font-extrabold text-[#0F172A] font-mono-tabular">
                        {priceDisplay.primaryText}
                      </span>
                      {priceDisplay.secondaryText && (
                        <span className="block text-[11px] text-[#64748B] font-mono-tabular">
                          {priceDisplay.secondaryText}
                        </span>
                      )}
                    </div>
                  </div>
                  {offer.description && (
                    <p className="mt-2.5 text-xs text-[#64748B] leading-relaxed">
                      {offer.description}
                    </p>
                  )}
                  <ul className="mt-3.5 space-y-2">
                    {offer.features.map((f, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-[#0F172A]">
                        <Check className="w-3.5 h-3.5 text-[#9A7420] shrink-0 mt-0.5" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onChooseOffer(offer);
                    onClose();
                  }}
                  className={`mt-5 w-full rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px] ${
                    fullPack
                      ? 'bg-[#0F172A] hover:bg-[#1E293B] text-[#C9A24D]'
                      : 'bg-[#C9A24D] hover:bg-[#B8903D] text-[#0F172A]'
                  }`}
                >
                  Choisir cette offre
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* -------------------- HELP MODAL -------------------- */
export const HelpModal: React.FC<{
  open: boolean;
  settings: HomeSettings;
  onClose: () => void;
}> = ({ open, settings, onClose }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-7 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] font-display">
            {settings.helpTitle || 'Aide Elite CV'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="mt-4 space-y-2.5 text-sm text-[#0F172A] leading-relaxed whitespace-pre-line">
          {settings.helpContent}
        </div>
        <p className="mt-4 text-xs font-medium text-[#64748B]">
          Elite CV · Version {APP_VERSION}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 w-full rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
        >
          Compris
        </button>
      </div>
    </div>
  );
};

/* -------------------- IMPORT CV MODAL -------------------- */
const INVALID_EXTRACTED_VALUES = new Set([
  'null',
  'undefined',
  'n/a',
  'na',
  'none',
  'non précisé',
  'non precise',
  'non renseigné',
  'non renseigne',
  'non spécifié',
  'non specifie',
  'inconnu',
  'à compléter',
  'a completer',
  'non trouvé',
  'non trouve',
  '-',
  '--',
]);

function cleanImportedText(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (INVALID_EXTRACTED_VALUES.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

function cleanImportedArray(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => stripImportedBulletPrefix(cleanImportedText(item)))
    .filter(Boolean);
}

type PendingImportSource =
  | { kind: 'file'; fileName: string; mimeType: string; base64Data: string }
  | { kind: 'text'; rawText: string };

const AI_IMPORT_BUSY_MESSAGE =
  "Le service d'analyse est très sollicité en ce moment. Réessayez dans quelques minutes, ou collez le texte de votre CV, ou remplissez-le manuellement à l'étape suivante.";

function isLikelyTechnicalError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('syntaxerror') ||
    lower.includes('unexpected token') ||
    lower.includes('typeerror') ||
    lower.includes('googlegenai') ||
    lower.includes('ai_timeout') ||
    lower.includes('empty_ai_response') ||
    lower.includes('invalid_ai_json') ||
    lower.includes('resource_exhausted') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    /\b(408|429|500|502|503|504)\b/.test(lower)
  );
}

export const ImportCvModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onImported: (cvData: CvData) => void;
  onStartManual?: () => void;
}> = ({ open, onClose, onImported, onStartManual }) => {
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [aiFailureNotice, setAiFailureNotice] = useState(false);
  const [pendingSource, setPendingSource] = useState<PendingImportSource | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [verifiedDraft, setVerifiedDraft] = useState<CvData | null>(null);
  const [sourceName, setSourceName] = useState<string>('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  if (!open) return null;

  const resetAndClose = () => {
    setValidationError('');
    setAiFailureNotice(false);
    setPendingSource(null);
    setPastedText('');
    setVerifiedDraft(null);
    setSourceName('');
    setLoading(false);
    onClose();
  };

  const executeParseRequest = async (source: PendingImportSource) => {
    setPendingSource(source);
    setValidationError('');
    setAiFailureNotice(false);
    setLoading(true);
    try {
      const payload =
        source.kind === 'file'
          ? {
              fileName: source.fileName,
              mimeType: source.mimeType,
              base64Data: source.base64Data,
            }
          : {
              fileName: 'cv-texte.txt',
              rawText: source.rawText,
            };

      const res = await fetch('/api/ai/parse-cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const rawBody = await res.text();
      let json: { cvData?: Partial<CvData>; error?: string; errorCode?: string } | null = null;
      try {
        json = rawBody
          ? (JSON.parse(rawBody) as { cvData?: Partial<CvData>; error?: string; errorCode?: string })
          : null;
      } catch {
        json = null;
      }

      if (res.ok && json?.cvData) {
        setSourceName(source.kind === 'file' ? source.fileName : 'Texte collé');
        setVerifiedDraft(normalizeImportedCv(json.cvData));
        return;
      }

      const isClientDocumentValidation =
        (res.status === 400 || res.status === 413 || res.status === 422) &&
        json?.errorCode !== 'AI_SERVICE_BUSY';

      if (
        isClientDocumentValidation &&
        typeof json?.error === 'string' &&
        json.error.trim() &&
        !isLikelyTechnicalError(json.error)
      ) {
        setValidationError(json.error.trim());
        return;
      }

      setAiFailureNotice(true);
    } catch {
      setAiFailureNotice(true);
    } finally {
      setLoading(false);
    }
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > 25 * 1024 * 1024) {
      setAiFailureNotice(false);
      setValidationError('Fichier trop volumineux (max 25 Mo). Compressez le PDF ou collez le texte.');
      return;
    }

    let base64Data = '';
    try {
      base64Data = await fileToBase64(file);
    } catch {
      setAiFailureNotice(false);
      setValidationError(
        'Impossible de lire ce fichier sur votre appareil. Réessayez ou collez le texte de votre CV.'
      );
      return;
    }

    await executeParseRequest({
      kind: 'file',
      fileName: file.name,
      mimeType: file.type,
      base64Data,
    });
  };

  const handlePasteImport = async () => {
    if (pastedText.trim().length < 25) {
      setAiFailureNotice(false);
      setValidationError('Collez au moins quelques lignes de votre CV.');
      return;
    }
    await executeParseRequest({
      kind: 'text',
      rawText: pastedText,
    });
  };

  const handleRetry = () => {
    if (loading) return;
    if (pendingSource) {
      void executeParseRequest(pendingSource);
      return;
    }
    if (pastedText.trim().length >= 25) {
      void executeParseRequest({ kind: 'text', rawText: pastedText });
    }
  };

  const handleFocusPaste = () => {
    textareaRef.current?.focus();
    textareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleManualEntry = () => {
    resetAndClose();
    onStartManual?.();
  };

  if (verifiedDraft) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-3 sm:p-5">
        <div className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white border border-slate-200/90 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 sm:px-7 py-4 shrink-0">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] font-display">
                Voici ce que nous avons lu dans votre CV
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Vérifiez et complétez si besoin les champs ci-dessous, puis validez pour voir votre CV.
              </p>
            </div>
            <button
              type="button"
              onClick={resetAndClose}
              className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200 min-w-[40px] min-h-[40px] flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <ImportVerificationPanel
            initialCv={verifiedDraft}
            sourceName={sourceName || 'Document importé'}
            onBackToUpload={() => {
              setVerifiedDraft(null);
              setValidationError('');
              setAiFailureNotice(false);
            }}
            onConfirm={(validatedCv) => {
              onImported(validatedCv);
              resetAndClose();
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-7 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] font-display">
              Importer mon CV
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              PDF, Word (.docx) ou photo depuis téléphone ou ordinateur.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200 min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <label
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#C9A24D]/70 bg-[#C9A24D]/8 p-6 transition-colors duration-200 ${
              loading ? 'cursor-wait opacity-90' : 'cursor-pointer hover:bg-[#C9A24D]/14'
            }`}
          >
            {loading ? (
              <Loader2 className="w-7 h-7 text-[#9A7420] animate-spin" />
            ) : (
              <FileUp className="w-7 h-7 text-[#9A7420]" />
            )}
            <span className="mt-2 text-sm font-semibold text-[#0F172A] text-center">
              {loading
                ? 'Analyse en cours, un instant…'
                : 'Sélectionner un fichier (PDF, Word, Photo)'}
            </span>
            <span className="mt-1 text-xs text-[#64748B] text-center">
              {loading && pendingSource?.kind === 'file'
                ? `Document : ${pendingSource.fileName}`
                : 'Formats acceptés : .pdf, .docx, .txt, .jpg, .png (même longs)'}
            </span>
            <input
              type="file"
              accept=".pdf,.docx,.doc,.txt,image/*"
              onChange={handleFile}
              disabled={loading}
              className="hidden"
            />
          </label>

          {loading && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 rounded-xl border border-[#C9A24D]/40 bg-[#F8FAFC] px-4 py-3 text-xs sm:text-sm font-medium text-[#0F172A]"
            >
              <Loader2 className="w-4 h-4 text-[#9A7420] animate-spin shrink-0" />
              <span>Analyse en cours, un instant…</span>
            </div>
          )}

          {aiFailureNotice && !loading && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50/90 p-4 space-y-3"
            >
              <p className="text-xs sm:text-sm font-medium text-[#0F172A] leading-relaxed">
                {AI_IMPORT_BUSY_MESSAGE}
              </p>
              {pendingSource?.kind === 'file' && (
                <p className="text-[11px] font-medium text-[#64748B]">
                  Fichier conservé : <span className="text-[#0F172A]">{pendingSource.fileName}</span>
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRetry}
                  disabled={!pendingSource && pastedText.trim().length < 25}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200 disabled:opacity-50 min-h-[38px]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Réessayer
                </button>
                <button
                  type="button"
                  onClick={handleFocusPaste}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-[#0F172A] shadow-xs active:scale-[0.98] transition-all duration-200 min-h-[38px]"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 text-[#9A7420]" />
                  Coller mon texte
                </button>
                <button
                  type="button"
                  onClick={handleManualEntry}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#C9A24D]/60 bg-[#C9A24D]/15 hover:bg-[#C9A24D]/25 px-3.5 py-2 text-xs font-semibold text-[#0F172A] shadow-xs active:scale-[0.98] transition-all duration-200 min-h-[38px]"
                >
                  <PenLine className="w-3.5 h-3.5 text-[#9A7420]" />
                  Remplir à la main
                </button>
              </div>
            </div>
          )}

          {validationError && !loading && (
            <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2.5 leading-relaxed">
              {validationError}
            </p>
          )}

          <div className="border-t border-slate-100 pt-3.5">
            <label className="block text-xs font-semibold text-[#0F172A] mb-1.5">
              Ou collez le texte de votre CV
            </label>
            <textarea
              ref={textareaRef}
              rows={4}
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              disabled={loading}
              placeholder="Collez ici le texte de votre CV existant..."
              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:outline-none focus:ring-2 focus:ring-[#C9A24D]/35 transition-all duration-200 disabled:opacity-60"
            />
            <button
              type="button"
              disabled={loading}
              onClick={handlePasteImport}
              className="mt-2.5 w-full rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200 disabled:opacity-50 min-h-[44px]"
            >
              {loading ? 'Analyse en cours, un instant…' : 'Analyser et vérifier les données lues'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

function normalizeImportedCv(raw: Partial<CvData> | undefined): CvData {
  const src = raw || {};
  const skills = cleanImportedArray(src.skills);
  const validSkillLevels = Array.isArray(src.skillLevels)
    ? src.skillLevels
        .map((s) => ({
          name: cleanImportedText(s?.name),
          level: typeof s?.level === 'number' && Number.isFinite(s.level) ? Math.round(s.level) : 0,
        }))
        .filter((s) => s.name && s.level > 0 && s.level <= 100)
    : [];

  return deduplicateEducationAndCertifications(
    {
      fullName: cleanImportedText(src.fullName),
      headline: cleanImportedText(src.headline),
      email: cleanImportedText(src.email),
      phone: cleanImportedText(src.phone),
      location: cleanImportedText(src.location),
      website: cleanImportedText(src.website),
      fontFamily: src.fontFamily || 'sans',
      fontSize: normalizeCvFontSize(src.fontSize, src),
      summary: cleanImportedText(src.summary),
      experiences: Array.isArray(src.experiences)
        ? src.experiences
            .map((e) => ({
              role: cleanImportedText(e?.role),
              company: cleanImportedText(e?.company),
              period: cleanImportedText(e?.period),
              location: cleanImportedText(e?.location),
              highlights: cleanImportedArray(e?.highlights),
            }))
            .filter((e) => e.role || e.company || e.period || e.location || e.highlights.length > 0)
        : [],
      education: Array.isArray(src.education)
        ? src.education
            .map((ed) => ({
              degree: cleanImportedText(ed?.degree),
              school: cleanImportedText(ed?.school),
              period: cleanImportedText(ed?.period),
              details: cleanImportedText(ed?.details),
            }))
            .filter((ed) => ed.degree || ed.school || ed.period || ed.details)
        : [],
      skills,
      ...(validSkillLevels.length > 0 ? { skillLevels: validSkillLevels } : {}),
      qualities: cleanImportedArray(src.qualities),
      languages: cleanImportedArray(src.languages),
      certifications: cleanImportedArray(src.certifications),
      projects: Array.isArray(src.projects)
        ? src.projects
            .map((p) => ({
              title: cleanImportedText(p?.title),
              role: cleanImportedText(p?.role),
              period: cleanImportedText(p?.period),
              description: cleanImportedText(p?.description),
            }))
            .filter((p) => p.title || p.role || p.period || p.description)
        : [],
      interests: cleanImportedArray(src.interests),
    },
    { classifyShortCourses: true }
  );
}

/* -------------------- SHARE APP MODAL -------------------- */
export const ShareAppModal: React.FC<{
  open: boolean;
  publicUrl: string;
  onClose: () => void;
}> = ({ open, publicUrl, onClose }) => {
  const [copied, setCopied] = useState(false);
  if (!open) return null;

  const shareText = `Découvrez Elite CV pour créer et télécharger votre CV professionnel : ${publicUrl}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = publicUrl;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <h2 className="text-base sm:text-lg font-bold text-[#0F172A] font-display">
            Partager Elite CV
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="mt-3 text-xs text-[#64748B]">
          Partagez l’application avec vos proches ou candidats :
        </p>

        <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-[#F8FAFC] p-2">
          <input
            type="text"
            readOnly
            value={publicUrl}
            className="flex-1 bg-transparent text-xs text-[#0F172A] outline-none px-1"
          />
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-3 py-2 text-xs font-bold text-[#0F172A] shadow-2xs active:scale-[0.98] transition-all duration-200 whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Lien copié' : 'Copier'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200"
          >
            <Share2 className="w-4 h-4" />
            WhatsApp
          </a>
          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(publicUrl)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200"
          >
            <Share2 className="w-4 h-4 text-[#C9A24D]" />
            Facebook
          </a>
        </div>
      </div>
    </div>
  );
};

/* -------------------- INSTALL MODAL -------------------- */
export const InstallModal: React.FC<{
  open: boolean;
  isIOS: boolean;
  isInstallable: boolean;
  onTriggerNativeInstall: () => Promise<boolean>;
  onClose: () => void;
}> = ({ open, isIOS, isInstallable, onTriggerNativeInstall, onClose }) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <h2 className="text-base sm:text-lg font-bold text-[#0F172A] font-display">
              Installer Elite CV
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-sm text-[#0F172A]">
          {isInstallable ? (
            <>
              <p className="text-[#64748B] text-xs sm:text-sm">
                Installez Elite CV sur votre écran d’accueil pour un accès rapide et hors ligne.
              </p>
              <button
                type="button"
                onClick={async () => {
                  const ok = await onTriggerNativeInstall();
                  if (ok) onClose();
                }}
                className="w-full rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
              >
                Installer maintenant
              </button>
            </>
          ) : isIOS ? (
            <div className="space-y-2 text-xs leading-relaxed text-[#0F172A]">
              <p className="font-semibold">Sur iPhone / iPad (Safari) :</p>
              <p>1. Touchez le bouton <strong>Partager</strong> en bas de Safari.</p>
              <p>2. Faites défiler et touchez <strong>Sur l’écran d’accueil</strong>.</p>
              <p>3. Touchez <strong>Ajouter</strong> en haut à droite.</p>
            </div>
          ) : (
            <div className="space-y-2 text-xs leading-relaxed text-[#0F172A]">
              <p className="font-semibold">Sur Android ou Ordinateur (Chrome / Edge) :</p>
              <p>
                Ouvrez le menu du navigateur (⋮) puis sélectionnez{' '}
                <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------- CLIENT ACCOUNT MODAL -------------------- */
export const AccountModal: React.FC<{
  open: boolean;
  user: User | null;
  savedCvs: UserCvDoc[];
  ownedPrivateLinks?: PrivateLinkDoc[];
  initialMode?: 'login' | 'register';
  initialAuthError?: string;
  autoCloseOnAuth?: boolean;
  onClose: () => void;
  onOpenClientSpace?: () => void;
  onOpenSavedCv: (doc: UserCvDoc) => void;
  onOpenPrivateLink?: (token: string) => void;
  onDeleteSavedCv: (id: string) => void;
}> = ({
  open,
  user,
  savedCvs,
  ownedPrivateLinks = [],
  initialMode = 'login',
  initialAuthError = '',
  autoCloseOnAuth = false,
  onClose,
  onOpenClientSpace,
  onOpenSavedCv,
  onOpenPrivateLink,
  onDeleteSavedCv,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const prevUserRef = React.useRef<User | null>(user);

  React.useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError('');
      setInfo('');
    }
  }, [open, initialMode]);

  React.useEffect(() => {
    const prevUser = prevUserRef.current;
    prevUserRef.current = user;
    if (open && autoCloseOnAuth && !prevUser && user) {
      onClose();
    }
  }, [open, autoCloseOnAuth, user, onClose]);

  if (!open) return null;

  const activePrivateLinks = ownedPrivateLinks.filter((l) => !isPrivateLinkInvalidOrExpired(l));
  const totalAccountCvs = savedCvs.length + activePrivateLinks.length;

  const displayedError = error || initialAuthError;

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'reset') {
        await sendPasswordResetFr(email);
        setInfo(
          'Un e-mail de réinitialisation vient d’être envoyé à votre adresse (pensez à vérifier vos courriers indésirables).'
        );
      } else if (mode === 'register') {
        await registerWithEmail(email, password);
        setInfo(
          'Compte créé ! Un e-mail de vérification vient de vous être envoyé.'
        );
      } else {
        await loginWithEmail(email, password);
      }
    } catch (err) {
      setError(translateAuthErrorFr(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await signInWithGoogleSmart();
      if (res.redirected) {
        setInfo('Redirection vers Google en cours...');
      }
    } catch (err) {
      setError(translateAuthErrorFr(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-7 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="md" />
            <div className="min-w-0">
              <h2 className="text-lg sm:text-xl font-bold text-[#0F172A] font-display">
                {user ? 'Mon compte & Mes CV' : 'Compte client (facultatif)'}
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5 truncate">
                {user
                  ? user.email
                  : 'Retrouvez vos CV sur tous vos appareils ou téléchargez directement sans compte.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] transition-colors duration-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {user ? (
          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                Mes CV ({totalAccountCvs})
              </h3>
              {totalAccountCvs === 0 ? (
                <p className="text-xs text-[#64748B] py-4 text-center rounded-xl border border-dashed border-slate-200">
                  Aucun CV enregistré pour le moment.
                </p>
              ) : (
                <div className="space-y-2">
                  {activePrivateLinks.map((linkDoc) => (
                    <button
                      key={`pl:${linkDoc.token}`}
                      type="button"
                      onClick={() => {
                        onOpenPrivateLink?.(linkDoc.token);
                        onClose();
                      }}
                      className="w-full text-left flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 transition-all duration-200"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#0F172A] truncate">{linkDoc.title}</p>
                        <p className="text-xs text-[#64748B]">
                          {linkDoc.status === 'unlocked'
                            ? 'Lien privé · Débloqué (PDF & Word)'
                            : 'Lien privé · En attente de paiement'}
                        </p>
                      </div>
                    </button>
                  ))}
                  {savedCvs.map((cvDoc) => (
                    <div
                      key={cvDoc.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 transition-all duration-200"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onOpenSavedCv(cvDoc);
                          onClose();
                        }}
                        className="flex-1 text-left min-w-0"
                      >
                        <p className="text-sm font-bold text-[#0F172A] truncate">{cvDoc.title}</p>
                        <p className="text-xs text-[#64748B]">
                          {cvDoc.status === 'unlocked' ? 'Débloqué · PDF & Word' : 'Aperçu avec filigrane'}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSavedCv(cvDoc.id)}
                        className="p-2 text-[#64748B] hover:text-rose-600 rounded-xl transition-colors duration-200"
                        title="Supprimer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {onOpenClientSpace && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenClientSpace();
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs font-bold text-[#C9A24D] shadow-sm transition-all duration-200 min-h-[44px]"
              >
                Ouvrir Mon espace client
              </button>
            )}

            <button
              type="button"
              onClick={() => logoutUser()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[44px]"
            >
              <LogOut className="w-4 h-4" />
              Se déconnecter
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <button
              type="button"
              onClick={handleGoogle}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 disabled:opacity-50 min-h-[44px]"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                />
              </svg>
              Continuer avec Google
            </button>

            <div className="relative flex items-center justify-center">
              <div className="border-t border-slate-200 w-full" />
              <span className="bg-white px-2 text-[11px] text-[#64748B] uppercase">ou par e-mail</span>
              <div className="border-t border-slate-200 w-full" />
            </div>

            {mode !== 'reset' && (
              <div className="flex rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfo('');
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all duration-200 ${
                    mode === 'login'
                      ? 'bg-[#0F172A] text-[#C9A24D] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  Connexion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError('');
                    setInfo('');
                  }}
                  className={`flex-1 py-2 text-xs font-semibold rounded-xl transition-all duration-200 ${
                    mode === 'register'
                      ? 'bg-[#0F172A] text-[#C9A24D] shadow-xs'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  Créer un compte
                </button>
              </div>
            )}

            <form onSubmit={handleEmailAuth} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#0F172A] mb-1">E-mail</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="vous@exemple.fr"
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] outline-none focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 transition-all duration-200"
                />
              </div>

              {mode !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-[#0F172A]">Mot de passe</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          setError('');
                          setInfo('');
                        }}
                        className="text-[11px] font-semibold text-[#8A661A] hover:text-[#0F172A] hover:underline"
                      >
                        Mot de passe oublié ?
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6 caractères minimum"
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-sm text-[#0F172A] outline-none focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 transition-all duration-200"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 disabled:opacity-50 min-h-[44px]"
              >
                {loading
                  ? 'Chargement...'
                  : mode === 'reset'
                  ? 'Envoyer le lien de réinitialisation'
                  : mode === 'register'
                  ? 'Créer mon compte'
                  : 'Se connecter'}
              </button>

              {mode === 'reset' && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setInfo('');
                  }}
                  className="w-full text-center text-xs font-semibold text-[#64748B] hover:text-[#0F172A]"
                >
                  Retour à la connexion
                </button>
              )}
            </form>

            {info && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                {info}
              </p>
            )}

            {displayedError && (
              <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                {displayedError}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

/* -------------------- STANDALONE INTERVIEW PREP ORDER MODAL -------------------- */
export const InterviewPrepOrderModal: React.FC<{
  open: boolean;
  offer: OfferItem | null;
  commerce: CommerceSettings;
  user: User | null;
  savedCvs: UserCvDoc[];
  activePromoCode: string;
  promoQuote: PromoQuoteResult | null;
  onPromoChange: (code: string, quote: PromoQuoteResult | null) => void;
  onOpenInterviewWorkspace?: () => void;
  onClose: () => void;
}> = ({
  open,
  offer,
  commerce,
  user,
  savedCvs,
  activePromoCode,
  promoQuote,
  onPromoChange,
  onOpenInterviewWorkspace,
  onClose,
}) => {
  const [clientName, setClientName] = useState(user?.displayName || '');
  const [clientContact, setClientContact] = useState(user?.email || '');
  const [targetPoste, setTargetPoste] = useState('');
  const [selectedCvId, setSelectedCvId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [createdOrder, setCreatedOrder] = useState<{
    orderId: string;
    whatsappUrl: string;
    appliedPriceText: string;
  } | null>(null);

  if (!open || !offer) return null;

  const offerQuote =
    promoQuote?.valid && promoQuote.offerPrices?.[offer.id]?.applicable
      ? promoQuote.offerPrices[offer.id]
      : null;
  const effectivePrice = offerQuote ? offerQuote.appliedPriceAmount : offer.priceAmount;
  const priceDisplay = getOfferPriceDisplay(effectivePrice, commerce);
  const hasPromoDiscount = Boolean(
    offerQuote && offerQuote.appliedPriceAmount < offerQuote.normalPriceAmount
  );

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setBusy(true);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        headers.Authorization = `Bearer ${await user.getIdToken()}`;
      }
      const guestKey = getOrCreateGuestKey();
      const targetCvId = selectedCvId || guestKey;
      const targetType = selectedCvId ? 'userCv' : 'other';
      const resolvedName = (clientName || user?.displayName || 'Client Elite CV').trim();
      const resolvedContact = (clientContact || user?.email || '').trim();

      const resp = await fetch('/api/orders/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          targetType,
          targetId: targetCvId,
          offerId: offer.id,
          promoCode: promoQuote?.valid ? promoQuote.code : undefined,
          guestKey,
          clientName: resolvedName,
          clientContact: resolvedContact,
          method: 'WhatsApp / Mobile Money',
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        order?: {
          id: string;
          appliedPriceAmount?: number;
          promoCode?: string;
        };
        error?: string;
      };
      if (!resp.ok || !data.order?.id) {
        setErrorMsg(data.error || 'Impossible d’enregistrer la commande pour le moment.');
        return;
      }

      const appliedText = formatCurrencyAmount(
        typeof data.order.appliedPriceAmount === 'number'
          ? data.order.appliedPriceAmount
          : effectivePrice,
        commerce.primaryCurrency
      );
      const promoLine = data.order.promoCode ? `\nCode promo : ${data.order.promoCode}` : '';
      const posteLine = targetPoste.trim() ? `\nPoste visé : ${targetPoste.trim()}` : '';
      const msg = `Bonjour Elite CV, je souhaite commander « ${offer.title} ».\nNom : ${resolvedName}\nMontant à régler : ${appliedText}${promoLine}${posteLine}\nCommande : ${data.order.id}\nVoici ma preuve de paiement.`;
      const waUrl = buildWhatsAppUrl(commerce.whatsappNumber, msg);

      setCreatedOrder({
        orderId: data.order.id,
        whatsappUrl: waUrl,
        appliedPriceText: appliedText,
      });

      const a = document.createElement('a');
      a.href = waUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } catch {
      setErrorMsg('Connexion au serveur impossible. Réessayez dans un instant.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/65 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white border border-slate-200/90 p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#C9A24D]/15 border border-[#C9A24D]/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#8A661A]">
              <MessageSquare className="w-3 h-3" />
              Offre à la carte
            </span>
            <h2 className="mt-1.5 text-lg font-bold text-[#0F172A] font-display break-words">
              {offer.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC] min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1">
            <span className="text-xs font-semibold text-[#64748B]">Tarif de l’offre</span>
            <div className="text-left sm:text-right font-mono-tabular">
              {hasPromoDiscount && offerQuote && (
                <span className="line-through text-xs text-[#94A3B8] mr-2">
                  {formatCurrencyAmount(offerQuote.normalPriceAmount, commerce.primaryCurrency)}
                </span>
              )}
              <span className="text-lg font-extrabold text-[#0F172A]">
                {priceDisplay.primaryText}
              </span>
              {priceDisplay.secondaryText && (
                <span className="block text-[11px] text-[#64748B]">
                  {priceDisplay.secondaryText}
                </span>
              )}
            </div>
          </div>
          {offer.description && (
            <p className="text-xs text-[#334155] leading-relaxed">{offer.description}</p>
          )}
          {offer.features.length > 0 && (
            <ul className="space-y-1.5 pt-1">
              {offer.features.map((feat, idx) => (
                <li key={idx} className="flex items-start gap-2 text-xs text-[#0F172A]">
                  <Check className="w-3.5 h-3.5 text-[#9A7420] shrink-0 mt-0.5" />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <PromoCodeInput
          offer={offer}
          commerce={commerce}
          activePromoCode={activePromoCode}
          promoQuote={promoQuote}
          onQuoteChange={(c, q) => {
            setCreatedOrder(null);
            onPromoChange(c, q);
          }}
          user={user}
        />

        <form onSubmit={handleSubmitOrder} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Votre nom complet
              </label>
              <input
                type="text"
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ex : Kouadio Jean"
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Téléphone ou e-mail
              </label>
              <input
                type="text"
                required
                value={clientContact}
                onChange={(e) => setClientContact(e.target.value)}
                placeholder="Ex : +229... ou e-mail"
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#0F172A] mb-1">
              Poste ou offre d’emploi ciblée (facultatif)
            </label>
            <input
              type="text"
              value={targetPoste}
              onChange={(e) => setTargetPoste(e.target.value)}
              placeholder="Ex : Chargé de projet, Comptable..."
              className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
            />
          </div>

          {user && savedCvs.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-[#0F172A] mb-1">
                Associer à l’un de vos CV enregistrés (facultatif)
              </label>
              <select
                value={selectedCvId}
                onChange={(e) => setSelectedCvId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A]"
              >
                <option value="">Commande autonome (sans CV lié)</option>
                {savedCvs.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title || c.cvData?.fullName || c.id}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
            {commerce.paymentMethodsText}
          </div>

          {errorMsg && (
            <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
              {errorMsg}
            </p>
          )}

          {createdOrder && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1.5">
              <p className="font-semibold">
                Commande {createdOrder.orderId} enregistrée ({createdOrder.appliedPriceText}).
              </p>
              <a
                href={createdOrder.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-bold text-emerald-800 underline"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                Ouvrir WhatsApp pour envoyer la preuve
              </a>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm disabled:opacity-60 min-h-[44px]"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <MessageCircle className="w-4 h-4" />
            )}
            Commander ({priceDisplay.primaryText}) et envoyer sur WhatsApp
          </button>

          {onOpenInterviewWorkspace && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenInterviewWorkspace();
              }}
              className="w-full rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              Préparer déjà ma fiche dans Mon espace
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
