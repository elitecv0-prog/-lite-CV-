import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Lock,
  MessageCircle,
  Palette,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { ACCENT_PALETTE, DEFAULT_OFFERS } from '../data/templates';
import { BrandLogo } from './BrandLogo';
import {
  buildEmptyCoverLetterForm,
  downloadCoverLetterAsPdf,
  downloadCoverLetterAsWord,
} from '../lib/exportCoverLetter';
import { fileToBase64 } from '../lib/exportCv';
import {
  db,
  generateUnguessableToken,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  buildWhatsAppUrl,
  formatCurrencyAmount,
  resolveOfferKind,
} from '../lib/pricing';
import type {
  CommerceSettings,
  CoverLetterDoc,
  CoverLetterFormData,
  CoverLetterLayout,
  CvData,
  CvFontFamily,
  OfferItem,
  PromoQuoteResult,
  UserCvDoc,
} from '../types/cv';
import { COVER_LETTER_TEMPLATES, CoverLetterRenderer } from './CoverLetterRenderer';
import { getOrCreateGuestKey, PromoCodeInput } from './PromoCodeInput';

const GUEST_LETTER_STORAGE_KEY = 'elite_cv_guest_letter_id';

interface CoverLetterWorkspaceProps {
  user: User | null;
  offers: OfferItem[];
  commerce: CommerceSettings;
  savedCvs: UserCvDoc[];
  initialLetterId?: string | null;
  activePromoCode: string;
  promoQuote: PromoQuoteResult | null;
  onPromoChange: (code: string, quote: PromoQuoteResult | null) => void;
  onBackHome: () => void;
  onOpenAuth: () => void;
}

export const CoverLetterWorkspace: React.FC<CoverLetterWorkspaceProps> = ({
  user,
  offers,
  commerce,
  savedCvs,
  initialLetterId,
  activePromoCode,
  promoQuote,
  onPromoChange,
  onBackHome,
  onOpenAuth,
}) => {
  const standaloneOffer = useMemo(() => {
    const found =
      offers.find(
        (o) => resolveOfferKind(o) === 'cover_letter' && o.active !== false && !o.archived
      ) ||
      offers.find((o) => resolveOfferKind(o) === 'cover_letter' && !o.archived) ||
      DEFAULT_OFFERS.find((o) => resolveOfferKind(o) === 'cover_letter') ||
      DEFAULT_OFFERS[0];
    return {
      ...found,
      priceLabel: found.priceLabel || formatCurrencyAmount(found.priceAmount, commerce.primaryCurrency),
    };
  }, [offers, commerce.primaryCurrency]);

  const [letterId, setLetterId] = useState<string>(() => {
    if (initialLetterId && initialLetterId.trim()) return initialLetterId.trim();
    try {
      const saved = localStorage.getItem(GUEST_LETTER_STORAGE_KEY);
      if (saved && saved.length >= 20) return saved;
    } catch {
      // ignore storage errors
    }
    const fresh = `cl_${generateUnguessableToken(26)}`;
    try {
      localStorage.setItem(GUEST_LETTER_STORAGE_KEY, fresh);
    } catch {
      // ignore
    }
    return fresh;
  });

  const [formData, setFormData] = useState<CoverLetterFormData>(() => buildEmptyCoverLetterForm());
  const [layout, setLayout] = useState<CoverLetterLayout>('classic');
  const [accentColor, setAccentColor] = useState<string>('#0F172A');
  const [fontFamily, setFontFamily] = useState<CvFontFamily>('sans');
  const [status, setStatus] = useState<'locked' | 'unlocked'>('locked');
  const [docExists, setDocExists] = useState(false);
  const [importedCvData, setImportedCvData] = useState<Partial<CvData> | null>(null);
  const [activeEditorTab, setActiveEditorTab] = useState<'guide' | 'edition' | 'design'>('guide');

  const [isExtractingOffer, setIsExtractingOffer] = useState(false);
  const [isImportingCv, setIsImportingCv] = useState(false);
  const [isGeneratingLetter, setIsGeneratingLetter] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingWord, setIsExportingWord] = useState(false);
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [lastOrderCode, setLastOrderCode] = useState<string>('');
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const previewRef = useRef<HTMLDivElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState(0.55);

  // Responsive A4 preview scaling
  useEffect(() => {
    const updateScale = () => {
      if (!previewContainerRef.current) return;
      const w = previewContainerRef.current.clientWidth;
      if (w > 120) {
        setPreviewScale(Math.min(0.88, Math.max(0.32, (w - 16) / 794)));
      }
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
  }, []);

  // Load existing letter doc if present in Firestore and listen for live admin unlock
  useEffect(() => {
    if (!letterId) return;
    const unsub = onSnapshot(
      doc(db, 'coverLetters', letterId),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as CoverLetterDoc;
          setDocExists(true);
          setStatus(data.status === 'unlocked' ? 'unlocked' : 'locked');
          if (data.layout) setLayout(data.layout);
          if (data.accentColor) setAccentColor(data.accentColor);
          if (data.fontFamily) setFontFamily(data.fontFamily);
          if (data.formData) {
            setFormData((prev) => ({ ...prev, ...data.formData }));
          }
        }
      },
      () => {
        // Ignore read error when doc does not exist yet
      }
    );
    return () => unsub();
  }, [letterId]);

  // Attach guest cover letter to signed-in user automatically when user logs in
  useEffect(() => {
    if (!user || !docExists || !letterId) return;
    updateDoc(doc(db, 'coverLetters', letterId), {
      userId: user.uid,
      isGuest: false,
      userEmail: user.email || '',
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // May already belong to user
    });
  }, [user, docExists, letterId]);

  const computeEffectiveOfferPrice = () => {
    const normal = Math.max(0, Math.round(standaloneOffer.priceAmount || 0));
    const quoteForOffer =
      promoQuote?.valid && promoQuote.offerPrices?.[standaloneOffer.id]
        ? promoQuote.offerPrices[standaloneOffer.id]
        : promoQuote?.valid && promoQuote.offerId === standaloneOffer.id
        ? {
            normalPriceAmount: promoQuote.normalPriceAmount,
            appliedPriceAmount: promoQuote.appliedPriceAmount,
            discountAmount: promoQuote.discountAmount,
            applicable: true,
          }
        : null;

    if (quoteForOffer && quoteForOffer.applicable) {
      return {
        normalPrice: quoteForOffer.normalPriceAmount,
        appliedPrice: quoteForOffer.appliedPriceAmount,
        discount: quoteForOffer.discountAmount,
        hasPromo: quoteForOffer.discountAmount > 0 || quoteForOffer.appliedPriceAmount !== quoteForOffer.normalPriceAmount,
      };
    }
    return {
      normalPrice: normal,
      appliedPrice: normal,
      discount: 0,
      hasPromo: false,
    };
  };

  const pricing = computeEffectiveOfferPrice();

  const persistCoverLetterToFirestore = async (nextForm?: CoverLetterFormData): Promise<string> => {
    const payloadForm = nextForm || formData;
    const docTitle =
      payloadForm.targetJobTitle?.trim()
        ? `Lettre - ${payloadForm.targetJobTitle.trim()}${
            payloadForm.companyName?.trim() ? ` (${payloadForm.companyName.trim()})` : ''
          }`
        : 'Lettre de motivation';

    const ref = doc(db, 'coverLetters', letterId);
    setIsSaving(true);
    try {
      if (!docExists) {
        await setDoc(ref, {
          userId: user ? user.uid : 'guest',
          isGuest: !user,
          title: docTitle.slice(0, 140),
          layout,
          accentColor,
          fontFamily,
          status: 'locked',
          offerId: standaloneOffer.id,
          formData: payloadForm,
          ...(user?.email ? { userEmail: user.email } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setDocExists(true);
      } else {
        await updateDoc(ref, {
          title: docTitle.slice(0, 140),
          layout,
          accentColor,
          fontFamily,
          offerId: standaloneOffer.id,
          formData: payloadForm,
          ...(user?.email ? { userEmail: user.email } : {}),
          updatedAt: serverTimestamp(),
        });
      }
      return letterId;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `coverLetters/${letterId}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleImportJobOfferFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsExtractingOffer(true);
    setFeedbackBanner(null);
    try {
      const base64Data = await fileToBase64(file);
      const resp = await fetch('/api/ai/extract-job-offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        }),
      });
      const json = (await resp.json()) as { extractedText?: string; error?: string };
      if (!resp.ok || !json.extractedText) {
        throw new Error(json.error || 'Impossible d’extraire le texte de cette offre.');
      }
      setFormData((prev) => ({ ...prev, jobOfferText: json.extractedText || '' }));
      setFeedbackBanner({ type: 'success', text: 'Offre d’emploi importée avec succès.' });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de l’import de l’offre.',
      });
    } finally {
      setIsExtractingOffer(false);
    }
  };

  const applyCvToForm = (cv: Partial<CvData>) => {
    setImportedCvData(cv);
    const expText = (cv.experiences || [])
      .slice(0, 4)
      .map((ex) => `${ex.role || ''} chez ${ex.company || ''} (${ex.period || ''})`)
      .filter((s) => s.trim().length > 4)
      .join(' ; ');
    const eduText = (cv.education || [])
      .slice(0, 2)
      .map((ed) => `${ed.degree || ''} - ${ed.school || ''}`)
      .filter((s) => s.trim().length > 3)
      .join(' ; ');
    const bgLines = [cv.summary || '', expText ? `Expériences : ${expText}` : '', eduText ? `Formation : ${eduText}` : '']
      .filter(Boolean)
      .join('\n');
    const skillsText = (cv.skills || []).slice(0, 12).join(', ');

    setFormData((prev) => ({
      ...prev,
      fullName: prev.fullName || cv.fullName || '',
      email: prev.email || cv.email || '',
      phone: prev.phone || cv.phone || '',
      location: prev.location || cv.location || '',
      targetJobTitle: prev.targetJobTitle || cv.headline || '',
      clientBackground: prev.clientBackground || bgLines,
      keyStrengths: prev.keyStrengths || skillsText,
      importedCvSummary: bgLines,
    }));
  };

  const handleImportCvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsImportingCv(true);
    setFeedbackBanner(null);
    try {
      const base64Data = await fileToBase64(file);
      const resp = await fetch('/api/ai/parse-cv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        }),
      });
      const json = (await resp.json()) as { cvData?: CvData; error?: string };
      if (!resp.ok || !json.cvData) {
        throw new Error(json.error || 'Analyse du CV impossible pour le moment.');
      }
      applyCvToForm(json.cvData);
      setFeedbackBanner({
        type: 'success',
        text: 'CV importé : vos coordonnées et expériences réelles ont été préremplies.',
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de la lecture du CV.',
      });
    } finally {
      setIsImportingCv(false);
    }
  };

  const handleGenerateWithAi = async () => {
    setIsGeneratingLetter(true);
    setFeedbackBanner(null);
    try {
      const resp = await fetch('/api/ai/cover-letter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: formData.fullName,
          targetJobTitle: formData.targetJobTitle,
          companyName: formData.companyName,
          recipientName: formData.recipientName,
          recipientRole: formData.recipientRole,
          jobOfferText: formData.jobOfferText,
          clientBackground: formData.clientBackground,
          keyStrengths: formData.keyStrengths,
          cvData: importedCvData || undefined,
        }),
      });
      const json = (await resp.json()) as {
        subjectLine?: string;
        salutation?: string;
        bodyParagraphs?: string[];
        closingFormula?: string;
        error?: string;
      };
      if (!resp.ok || !json.bodyParagraphs) {
        throw new Error(json.error || 'Impossible de rédiger la lettre pour le moment.');
      }
      const updatedForm: CoverLetterFormData = {
        ...formData,
        subjectLine: json.subjectLine || formData.subjectLine,
        salutation: json.salutation || formData.salutation,
        bodyParagraphs: json.bodyParagraphs,
        closingFormula: json.closingFormula || formData.closingFormula,
      };
      setFormData(updatedForm);
      setActiveEditorTab('edition');
      await persistCoverLetterToFirestore(updatedForm);
      setFeedbackBanner({
        type: 'success',
        text: 'Lettre rédigée à partir de vos informations réelles. Vous pouvez maintenant la relire et l’ajuster librement.',
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Service momentanément indisponible.',
      });
    } finally {
      setIsGeneratingLetter(false);
    }
  };

  const handleOrderAndWhatsApp = async () => {
    setIsCreatingOrder(true);
    setFeedbackBanner(null);
    try {
      const savedId = await persistCoverLetterToFirestore();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (user) {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      }
      const resp = await fetch('/api/orders/checkout', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          offerId: standaloneOffer.id,
          promoCode: promoQuote?.valid ? promoQuote.code : undefined,
          method: 'Mobile Money / WhatsApp',
          targetType: 'coverLetter',
          targetId: savedId,
          coverLetterId: savedId,
          clientName: formData.fullName || 'Client Elite CV',
          clientContact: formData.phone || formData.email || '',
          guestKey: getOrCreateGuestKey(),
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        error?: string;
        order?: {
          id: string;
          priceLabel: string;
          appliedPriceAmount: number;
          promoCode?: string;
        };
      };
      if (!resp.ok || !data.ok || !data.order) {
        throw new Error(data.error || 'Erreur lors de la création de la commande.');
      }

      setLastOrderCode(data.order.id);
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const letterUrl = `${origin}/?lettre=${encodeURIComponent(savedId)}`;
      const msgLines = [
        `Bonjour Elite CV, je souhaite débloquer ma lettre de motivation.`,
        `Client : ${formData.fullName || 'Non renseigné'}`,
        `Poste visé : ${formData.targetJobTitle || 'Non renseigné'}`,
        `Offre : ${standaloneOffer.title}`,
        data.order.promoCode ? `Code promo : ${data.order.promoCode}` : '',
        `Montant à régler : ${data.order.priceLabel}`,
        `Référence commande : ${data.order.id}`,
        `Lien lettre : ${letterUrl}`,
      ]
        .filter(Boolean)
        .join('\n');

      const waUrl = buildWhatsAppUrl(commerce.whatsappNumber, msgLines);
      const a = document.createElement('a');
      a.href = waUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
      setFeedbackBanner({
        type: 'info',
        text: `Commande ${data.order.id} enregistrée (${data.order.priceLabel}). Dès validation de votre paiement par notre équipe, les téléchargements PDF et Word se débloqueront automatiquement ici.`,
      });
    } catch (err) {
      setFeedbackBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer la commande.',
      });
    } finally {
      setIsCreatingOrder(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (status !== 'unlocked' || !previewRef.current) return;
    setIsExportingPdf(true);
    try {
      await persistCoverLetterToFirestore();
      const baseName = `lettre-motivation-${(formData.fullName || 'elite-cv')
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')}`;
      await downloadCoverLetterAsPdf(previewRef.current, baseName);
    } catch {
      setFeedbackBanner({
        type: 'error',
        text: 'Impossible de générer le PDF pour le moment.',
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadWord = async () => {
    if (status !== 'unlocked') return;
    setIsExportingWord(true);
    try {
      await persistCoverLetterToFirestore();
      const baseName = `lettre-motivation-${(formData.fullName || 'elite-cv')
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')}`;
      await downloadCoverLetterAsWord({
        formData,
        layout,
        accentColor,
        fontFamily,
        fileName: baseName,
      });
    } catch {
      setFeedbackBanner({
        type: 'error',
        text: 'Impossible de générer le document Word pour le moment.',
      });
    } finally {
      setIsExportingWord(false);
    }
  };

  const updateParagraph = (index: number, value: string) => {
    setFormData((prev) => {
      const next = [...prev.bodyParagraphs];
      next[index] = value;
      return { ...prev, bodyParagraphs: next };
    });
  };

  const addParagraph = () => {
    setFormData((prev) => ({
      ...prev,
      bodyParagraphs: [...prev.bodyParagraphs, ''],
    }));
  };

  const removeParagraph = (index: number) => {
    setFormData((prev) => ({
      ...prev,
      bodyParagraphs:
        prev.bodyParagraphs.length > 1
          ? prev.bodyParagraphs.filter((_, i) => i !== index)
          : prev.bodyParagraphs,
    }));
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              Accueil
            </button>
            <BrandLogo size="md" />
            <div>
              <h1 className="text-base sm:text-lg font-bold text-[#0F172A] leading-tight">
                Studio Lettre de Motivation
              </h1>
              <p className="text-xs text-[#64748B]">
                Rédaction guidée sans CV préalable · Export PDF & Word
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void persistCoverLetterToFirestore()}
              disabled={isSaving}
              className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
            {!user && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-lg bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1E293B] cursor-pointer"
              >
                Connexion / Mon espace
              </button>
            )}
          </div>
        </div>
      </header>

      {feedbackBanner && (
        <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
          <div
            className={`rounded-lg border px-4 py-3 text-sm font-medium ${
              feedbackBanner.type === 'error'
                ? 'border-[#FECDD3] bg-[#FFF1F2] text-[#9F1239]'
                : feedbackBanner.type === 'success'
                ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                : 'border-[#CBD5E1] bg-white text-[#0F172A]'
            }`}
          >
            {feedbackBanner.text}
          </div>
        </div>
      )}

      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12">
        {/* Left: Guided Form, Editor, Design */}
        <section className="lg:col-span-6 space-y-4">
          <div className="flex rounded-xl border border-[#E2E8F0] bg-white p-1">
            <button
              type="button"
              onClick={() => setActiveEditorTab('guide')}
              className={`flex-1 rounded-lg py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeEditorTab === 'guide'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              1. Infos & IA
            </button>
            <button
              type="button"
              onClick={() => setActiveEditorTab('edition')}
              className={`flex-1 rounded-lg py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeEditorTab === 'edition'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              2. Texte libre
            </button>
            <button
              type="button"
              onClick={() => setActiveEditorTab('design')}
              className={`flex-1 rounded-lg py-2 text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                activeEditorTab === 'design'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              3. Modèle & Style
            </button>
          </div>

          {activeEditorTab === 'guide' && (
            <div className="space-y-5 rounded-xl border border-[#E2E8F0] bg-white p-5">
              {/* Optional CV Import */}
              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide text-[#0F172A]">
                      Import de CV (facultatif)
                    </div>
                    <p className="text-xs text-[#64748B]">
                      Préremplissez à partir d’un fichier ou d’un CV enregistré, ou saisissez directement ci-dessous.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer">
                    {isImportingCv ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    Importer un CV
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,image/*"
                      onChange={handleImportCvFile}
                      className="hidden"
                    />
                  </label>
                </div>

                {savedCvs.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    <span className="text-xs text-[#475569]">Ou choisir un CV :</span>
                    {savedCvs.slice(0, 4).map((scv) => (
                      <button
                        key={scv.id}
                        type="button"
                        onClick={() => {
                          applyCvToForm(scv.cvData);
                          setFeedbackBanner({
                            type: 'success',
                            text: `Informations reprises depuis « ${scv.title} ».`,
                          });
                        }}
                        className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:border-[#0F172A] cursor-pointer"
                      >
                        {scv.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Coordinates */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Nom complet *
                  </label>
                  <input
                    type="text"
                    value={formData.fullName}
                    onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                    placeholder="Ex : Awa Koné"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Téléphone
                  </label>
                  <input
                    type="text"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    placeholder="+229 ..."
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    placeholder="awa@exemple.com"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Ville / Pays
                  </label>
                  <input
                    type="text"
                    value={formData.location}
                    onChange={(e) => setFormData({ ...formData, location: e.target.value })}
                    placeholder="Ex : Cotonou, Bénin"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
              </div>

              {/* Target Role & Company */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Poste visé *
                  </label>
                  <input
                    type="text"
                    value={formData.targetJobTitle}
                    onChange={(e) => setFormData({ ...formData, targetJobTitle: e.target.value })}
                    placeholder="Ex : Comptable Senior"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Entreprise *
                  </label>
                  <input
                    type="text"
                    value={formData.companyName}
                    onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                    placeholder="Ex : Société Atlantique"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Nom du destinataire (facultatif)
                  </label>
                  <input
                    type="text"
                    value={formData.recipientName}
                    onChange={(e) => setFormData({ ...formData, recipientName: e.target.value })}
                    placeholder="Ex : Mme Claire Diallo"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Fonction du destinataire
                  </label>
                  <input
                    type="text"
                    value={formData.recipientRole}
                    onChange={(e) => setFormData({ ...formData, recipientRole: e.target.value })}
                    placeholder="Ex : Directrice des Ressources Humaines"
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
              </div>

              {/* Job Offer */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-[#334155]">
                    Offre d’emploi (à coller ou importer)
                  </label>
                  <label className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F172A] hover:underline cursor-pointer">
                    {isExtractingOffer ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <FileText className="w-3 h-3" />
                    )}
                    Importer l’offre
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,image/*"
                      onChange={handleImportJobOfferFile}
                      className="hidden"
                    />
                  </label>
                </div>
                <textarea
                  rows={4}
                  value={formData.jobOfferText}
                  onChange={(e) => setFormData({ ...formData, jobOfferText: e.target.value })}
                  placeholder="Collez ici les missions et profil recherché de l'offre..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                />
              </div>

              {/* Background & Strengths */}
              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Votre parcours réel (expériences, diplômes, réalisations) *
                </label>
                <textarea
                  rows={4}
                  value={formData.clientBackground}
                  onChange={(e) => setFormData({ ...formData, clientBackground: e.target.value })}
                  placeholder="Décrivez uniquement vos vrais postes, formations et réussites..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Vos atouts & compétences clés
                </label>
                <textarea
                  rows={2}
                  value={formData.keyStrengths}
                  onChange={(e) => setFormData({ ...formData, keyStrengths: e.target.value })}
                  placeholder="Ex : Maîtrise SYSCOHADA, Excel avancé, gestion de trésorerie..."
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleGenerateWithAi}
                disabled={isGeneratingLetter}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-sm font-bold text-white transition-colors disabled:opacity-60 cursor-pointer"
              >
                {isGeneratingLetter ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Rédaction en cours…
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4 text-[#C9A24D]" />
                    Rédiger ma lettre à partir de mes infos réelles
                  </>
                )}
              </button>
            </div>
          )}

          {activeEditorTab === 'edition' && (
            <div className="space-y-4 rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Date de la lettre
                  </label>
                  <input
                    type="text"
                    value={formData.letterDate || ''}
                    onChange={(e) => setFormData({ ...formData, letterDate: e.target.value })}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#334155] mb-1">
                    Formule d’appel
                  </label>
                  <input
                    type="text"
                    value={formData.salutation}
                    onChange={(e) => setFormData({ ...formData, salutation: e.target.value })}
                    className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">Objet</label>
                <input
                  type="text"
                  value={formData.subjectLine}
                  onChange={(e) => setFormData({ ...formData, subjectLine: e.target.value })}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm font-semibold focus:border-[#0F172A] focus:outline-none"
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#334155]">
                    Paragraphes de la lettre
                  </label>
                  <button
                    type="button"
                    onClick={addParagraph}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F172A] hover:underline cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter un paragraphe
                  </button>
                </div>

                {formData.bodyParagraphs.map((para, idx) => (
                  <div key={idx} className="relative">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[11px] font-medium text-[#64748B]">
                        Paragraphe {idx + 1}
                      </span>
                      {formData.bodyParagraphs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeParagraph(idx)}
                          className="inline-flex items-center gap-1 text-[11px] text-[#9F1239] hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          Supprimer
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={4}
                      value={para}
                      onChange={(e) => updateParagraph(idx, e.target.value)}
                      className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm leading-relaxed focus:border-[#0F172A] focus:outline-none"
                    />
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#334155] mb-1">
                  Formule de politesse
                </label>
                <textarea
                  rows={2}
                  value={formData.closingFormula}
                  onChange={(e) => setFormData({ ...formData, closingFormula: e.target.value })}
                  className="w-full rounded-lg border border-[#CBD5E1] px-3 py-2 text-sm focus:border-[#0F172A] focus:outline-none"
                />
              </div>
            </div>
          )}

          {activeEditorTab === 'design' && (
            <div className="space-y-5 rounded-xl border border-[#E2E8F0] bg-white p-5">
              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A] mb-3">
                  <FileText className="w-4 h-4 text-[#C9A24D]" />
                  Mise en page (4 modèles)
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {COVER_LETTER_TEMPLATES.map((tpl) => {
                    const selected = layout === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => setLayout(tpl.id)}
                        className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                          selected
                            ? 'border-[#0F172A] bg-[#F8FAFC]'
                            : 'border-[#E2E8F0] hover:border-[#94A3B8]'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold text-[#0F172A]">{tpl.name}</span>
                          <span className="text-[11px] font-semibold text-[#64748B]">{tpl.tag}</span>
                        </div>
                        <p className="mt-1 text-xs text-[#64748B]">{tpl.description}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-2 text-sm font-bold text-[#0F172A] mb-3">
                  <Palette className="w-4 h-4 text-[#C9A24D]" />
                  Couleur principale
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {ACCENT_PALETTE.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setAccentColor(c.hex)}
                      title={c.name}
                      className={`h-8 w-8 rounded-full border-2 transition-transform cursor-pointer ${
                        accentColor === c.hex
                          ? 'scale-110 border-[#0F172A] ring-2 ring-[#C9A24D]'
                          : 'border-white'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <div className="text-sm font-bold text-[#0F172A] mb-2">Typographie</div>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'sans' as const, label: 'Sans Serif' },
                    { id: 'serif' as const, label: 'Classique Serif' },
                    { id: 'display' as const, label: 'Moderne' },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontFamily(f.id)}
                      className={`rounded-lg border py-2 text-xs font-semibold cursor-pointer ${
                        fontFamily === f.id
                          ? 'border-[#0F172A] bg-[#0F172A] text-white'
                          : 'border-[#E2E8F0] text-[#334155] hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right: Live A4 Preview + Promo / Checkout / Unlocked Downloads */}
        <section className="lg:col-span-6 space-y-4">
          {/* Action / Payment Card */}
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="w-full sm:w-auto sm:min-w-0 sm:flex-1">
                <span className="block text-xs font-bold uppercase tracking-wider text-[#64748B] break-words">
                  {standaloneOffer.title}
                </span>
                <div className="mt-1 flex items-baseline gap-2 font-mono-tabular">
                  {pricing.hasPromo && (
                    <span className="text-sm line-through text-[#94A3B8]">
                      {formatCurrencyAmount(pricing.normalPrice, commerce.primaryCurrency)}
                    </span>
                  )}
                  <span className="text-2xl font-bold text-[#0F172A]">
                    {formatCurrencyAmount(pricing.appliedPrice, commerce.primaryCurrency)}
                  </span>
                </div>
              </div>

              {status === 'unlocked' ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-1.5 text-xs font-bold text-[#047857]">
                  <CheckCircle2 className="w-4 h-4" />
                  Débloquée
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1.5 text-xs font-semibold text-[#475569]">
                  <Lock className="w-3.5 h-3.5 text-[#C9A24D]" />
                  Aperçu avec filigrane
                </span>
              )}
            </div>

            {status === 'unlocked' ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={isExportingPdf}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-sm font-bold text-white transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isExportingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Télécharger en PDF
                </button>
                <button
                  type="button"
                  onClick={handleDownloadWord}
                  disabled={isExportingWord}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#0F172A] bg-white hover:bg-[#F8FAFC] px-4 py-2.5 text-sm font-bold text-[#0F172A] transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isExportingWord ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <FileText className="w-4 h-4" />
                  )}
                  Télécharger en Word (.docx)
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <PromoCodeInput
                  offer={standaloneOffer}
                  commerce={commerce}
                  activePromoCode={activePromoCode}
                  promoQuote={promoQuote}
                  onQuoteChange={onPromoChange}
                  user={user}
                />

                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wide text-[#0F172A]">
                    Comment payer ({formatCurrencyAmount(pricing.appliedPrice, commerce.primaryCurrency)})
                  </div>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-[#334155]">
                    {commerce.paymentMethodsText}
                  </p>
                  {commerce.paymentNote && (
                    <p className="text-xs text-[#64748B]">{commerce.paymentNote}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleOrderAndWhatsApp}
                  disabled={isCreatingOrder}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#047857] hover:bg-[#065F46] px-4 py-3 text-sm font-bold text-white transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isCreatingOrder ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <MessageCircle className="w-4 h-4" />
                  )}
                  Valider ({formatCurrencyAmount(pricing.appliedPrice, commerce.primaryCurrency)}) & payer sur WhatsApp
                </button>

                {lastOrderCode && (
                  <p className="text-xs text-center text-[#64748B]">
                    Référence de commande : <span className="font-semibold text-[#0F172A]">{lastOrderCode}</span>
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Live A4 Preview */}
          <div
            ref={previewContainerRef}
            className="rounded-xl border border-[#E2E8F0] bg-[#E2E8F0]/50 p-3 flex justify-center overflow-hidden"
          >
            <div
              style={{
                width: `${794 * previewScale}px`,
                height: `${1123 * previewScale}px`,
                position: 'relative',
              }}
            >
              <div
                ref={previewRef}
                style={{
                  transform: `scale(${previewScale})`,
                  transformOrigin: 'top left',
                  width: '794px',
                  height: '1123px',
                }}
                className="shadow-sm"
              >
                <CoverLetterRenderer
                  formData={formData}
                  layout={layout}
                  accentColor={accentColor}
                  fontFamily={fontFamily}
                  showWatermark={status !== 'unlocked'}
                />
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
