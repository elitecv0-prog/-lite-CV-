import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileText,
  Loader2,
  Lock,
  MessageCircle,
  Palette,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import { ACCENT_PALETTE } from '../data/templates';
import { layoutToDocxMeta } from '../lib/cvDensity';
import {
  downloadBase64File,
  downloadCvAsPdf,
  downloadCvAsWord,
  sanitizeCvForFirestore,
  triggerBlobDownload,
} from '../lib/exportCv';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { buildWhatsAppUrl } from '../lib/pricing';
import { CommerceSettings, CvTemplate, PrivateLinkDoc, UnlockedFileDoc } from '../types/cv';
import { CvRenderer } from './CvRenderer';

interface PrivateLinkViewProps {
  token: string;
  templates: CvTemplate[];
  commerce: CommerceSettings;
  user: User | null;
  onOpenAccount: () => void;
}

export const PrivateLinkView: React.FC<PrivateLinkViewProps> = ({
  token,
  templates,
  commerce,
  user,
  onOpenAccount,
}) => {
  const [linkDoc, setLinkDoc] = useState<PrivateLinkDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [pdfFile, setPdfFile] = useState<UnlockedFileDoc | null>(null);
  const [wordFile, setWordFile] = useState<UnlockedFileDoc | null>(null);

  const [exporting, setExporting] = useState<'pdf' | 'word' | null>(null);
  const [savingDesign, setSavingDesign] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [lockedNotice, setLockedNotice] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const cvRef = useRef<HTMLDivElement | null>(null);
  const paymentBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLoading(true);
    const refDoc = doc(db, 'privateLinks', token);
    const unsub = onSnapshot(
      refDoc,
      (snap) => {
        if (!snap.exists()) {
          setNotFound(true);
          setLinkDoc(null);
        } else {
          setNotFound(false);
          setLinkDoc(snap.data() as PrivateLinkDoc);
        }
        setLoading(false);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `privateLinks/${token}`);
      }
    );
    return () => unsub();
  }, [token, refreshTick]);

  // Fetch protected original PDF & Word files only when unlocked
  useEffect(() => {
    if (!linkDoc || linkDoc.status !== 'unlocked') {
      setPdfFile(null);
      setWordFile(null);
      return;
    }

    const loadFiles = async () => {
      if (linkDoc.hasPdfFile) {
        try {
          const snap = await getDoc(doc(db, 'privateLinks', token, 'unlockedFiles', 'pdf'));
          if (snap.exists()) setPdfFile(snap.data() as UnlockedFileDoc);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `privateLinks/${token}/unlockedFiles/pdf`);
        }
      }
      if (linkDoc.hasWordFile) {
        try {
          const snap = await getDoc(doc(db, 'privateLinks', token, 'unlockedFiles', 'word'));
          if (snap.exists()) setWordFile(snap.data() as UnlockedFileDoc);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `privateLinks/${token}/unlockedFiles/word`);
        }
      }
    };

    void loadFiles();
  }, [linkDoc?.status, linkDoc?.hasPdfFile, linkDoc?.hasWordFile, token]);

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] p-6">
        <Loader2 className="w-8 h-8 text-[#9A7420] animate-spin" />
        <p className="mt-3 text-sm font-medium text-[#64748B]">Chargement de votre CV...</p>
      </div>
    );
  }

  if (notFound || !linkDoc) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] p-6">
        <div className="max-w-md w-full rounded-2xl bg-white border border-slate-200/90 p-6 text-center shadow-lg">
          <h1 className="text-lg font-bold text-[#0F172A] font-display">Lien privé introuvable</h1>
          <p className="mt-2 text-sm text-[#64748B]">
            Ce lien n’existe pas ou a été supprimé. Vérifiez l’adresse envoyée par votre conseiller.
          </p>
        </div>
      </div>
    );
  }

  const isUnlocked = linkDoc.status === 'unlocked';
  const activeTemplate =
    templates.find((t) => t.id === linkDoc.templateId) || templates[0];

  const handleUpdateAppearance = async (nextTemplateId: string, nextColor: string) => {
    if (!isUnlocked) return;
    setSavingDesign(true);
    try {
      await updateDoc(doc(db, 'privateLinks', token), {
        templateId: nextTemplateId,
        accentColor: nextColor,
        updatedAt: serverTimestamp(),
      });
      setSavedNotice('Design mis à jour');
      setTimeout(() => setSavedNotice(''), 2000);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `privateLinks/${token}`);
    } finally {
      setSavingDesign(false);
    }
  };

  const handleSaveToMyAccount = async () => {
    if (!user) {
      onOpenAccount();
      return;
    }
    setSavingDesign(true);
    try {
      await addDoc(collection(db, 'userCvs'), {
        userId: user.uid,
        title: linkDoc.title || `CV — ${linkDoc.clientName}`,
        templateId: linkDoc.templateId,
        accentColor: linkDoc.accentColor,
        status: 'locked',
        cvData: sanitizeCvForFirestore(linkDoc.cvData),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!linkDoc.ownerUid && isUnlocked) {
        await updateDoc(doc(db, 'privateLinks', token), {
          ownerUid: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
      setSavedNotice('Copie ajoutée à votre compte');
      setTimeout(() => setSavedNotice(''), 2500);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'userCvs');
    } finally {
      setSavingDesign(false);
    }
  };

  const downloadFromStoredDoc = async (fileDoc: UnlockedFileDoc) => {
    if (fileDoc.storageUrl) {
      try {
        const resp = await fetch(fileDoc.storageUrl);
        if (resp.ok) {
          const blob = await resp.blob();
          triggerBlobDownload(blob, fileDoc.fileName);
          return;
        }
      } catch {
        // Fallback to direct anchor download if CORS prevents fetch
      }
      const a = document.createElement('a');
      a.href = fileDoc.storageUrl;
      a.download = fileDoc.fileName;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    } else if (fileDoc.base64Data) {
      downloadBase64File(fileDoc.base64Data, fileDoc.mimeType, fileDoc.fileName);
    }
  };

  const handleDownloadPdf = async () => {
    if (!isUnlocked) {
      setLockedNotice(
        'Téléchargement protégé : effectuez le règlement ci-dessous puis contactez votre conseiller pour déverrouiller les versions PDF et Word sans filigrane.'
      );
      paymentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setExporting('pdf');
    try {
      if (pdfFile && (pdfFile.storageUrl || pdfFile.base64Data)) {
        await downloadFromStoredDoc(pdfFile);
      } else if (cvRef.current) {
        await downloadCvAsPdf(cvRef.current, `${linkDoc.title || 'mon-cv'}.pdf`);
      }
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadWord = async () => {
    if (!isUnlocked) {
      setLockedNotice(
        'Téléchargement protégé : effectuez le règlement ci-dessous puis contactez votre conseiller pour déverrouiller les versions PDF et Word sans filigrane.'
      );
      paymentBoxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setExporting('word');
    try {
      if (wordFile && (wordFile.storageUrl || wordFile.base64Data)) {
        await downloadFromStoredDoc(wordFile);
      } else {
        await downloadCvAsWord(
          linkDoc.cvData,
          linkDoc.accentColor,
          `${linkDoc.title || 'mon-cv'}.docx`,
          layoutToDocxMeta(activeTemplate.layout, linkDoc.accentColor, linkDoc.cvData)
        );
      }
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadCustomizedPdf = async () => {
    if (!cvRef.current || !isUnlocked) return;
    setExporting('pdf');
    try {
      await downloadCvAsPdf(cvRef.current, `${linkDoc.title || 'mon-cv'}.pdf`);
    } finally {
      setExporting(null);
    }
  };

  const handleDownloadCustomizedWord = async () => {
    if (!isUnlocked) return;
    setExporting('word');
    try {
      await downloadCvAsWord(
        linkDoc.cvData,
        linkDoc.accentColor,
        `${linkDoc.title || 'mon-cv'}.docx`,
        layoutToDocxMeta(activeTemplate.layout, linkDoc.accentColor, linkDoc.cvData)
      );
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] pb-12">
      {/* Focused Private Client Header */}
      <header className="bg-white border-b border-slate-200/90 shadow-[0_1px_12px_rgba(15,23,42,0.04)] px-4 py-3">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="text-lg font-bold tracking-tight text-[#0F172A] font-display">
              Elite CV
            </span>
            <p className="text-xs text-[#64748B]">
              Espace privé de <strong className="text-[#0F172A]">{linkDoc.clientName}</strong>
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isUnlocked ? (
              <>
                <button
                  type="button"
                  onClick={handleSaveToMyAccount}
                  disabled={savingDesign}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
                >
                  <UserPlus className="w-4 h-4 text-[#9A7420]" />
                  <span>{user ? 'Sauvegarder sur mon compte' : 'Créer un compte pour revenir'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setRefreshTick((n) => n + 1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] hover:border-[#C9A24D]/60 shadow-2xs active:scale-[0.98] transition-all duration-200 min-h-[40px]"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#9A7420]" />
                Actualiser le statut
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 pt-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Status / Controls Panel */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl bg-white border border-slate-200/90 p-5 space-y-4 shadow-sm">
            {!isUnlocked ? (
              <>
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#C9A24D]/15 border border-[#C9A24D]/45 flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5 text-[#9A7420]" />
                  </div>
                  <div>
                    <h1 className="text-base font-bold text-[#0F172A] font-display">
                      Aperçu prêt — En attente de déverrouillage
                    </h1>
                    <p className="mt-1 text-xs text-[#64748B] leading-relaxed">
                      Votre CV « {linkDoc.title} » est prêt. Effectuez le règlement directement
                      auprès de votre conseiller ({linkDoc.priceLabel || 'selon offre convenue'}).
                      Dès validation, ce même lien se déverrouillera automatiquement pour le
                      téléchargement PDF et Word.
                    </p>
                  </div>
                </div>
                {/* Visible PDF & Word Download Buttons (unlocked after admin validation) */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                    >
                      {exporting === 'pdf' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 opacity-90 shrink-0" />
                      )}
                      Télécharger en PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadWord}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                    >
                      {exporting === 'word' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Lock className="w-4 h-4 opacity-90 shrink-0" />
                      )}
                      Télécharger en Word
                    </button>
                  </div>
                  {lockedNotice && (
                    <p className="text-xs font-medium text-[#0F172A] bg-[#C9A24D]/14 border border-[#C9A24D]/45 rounded-xl p-2.5 leading-relaxed">
                      {lockedNotice}
                    </p>
                  )}
                </div>

                {linkDoc.offerLabel && (
                  <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#64748B]">{linkDoc.offerLabel}</span>
                    <span className="font-bold text-[#0F172A] font-mono-tabular">
                      {linkDoc.priceLabel}
                    </span>
                  </div>
                )}

                <div
                  ref={paymentBoxRef}
                  className="rounded-xl border border-[#C9A24D]/55 bg-[#C9A24D]/8 p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-bold text-[#0F172A]">Comment payer</p>
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                    {commerce.paymentMethodsText}
                  </div>
                  {commerce.paymentNote && (
                    <p className="text-[11px] text-[#64748B] leading-relaxed">
                      {commerce.paymentNote}
                    </p>
                  )}
                  <a
                    href={buildWhatsAppUrl(
                      commerce.whatsappNumber,
                      `Bonjour Elite CV, je suis ${linkDoc.clientName}. Voici la preuve de paiement pour débloquer mon CV « ${linkDoc.title} » (${linkDoc.priceLabel || 'offre convenue'}).`
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[44px]"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Envoyer la preuve sur WhatsApp
                  </a>
                </div>
              </>
            ) : (
              <>
                <div>
                  <span className="text-xs font-semibold text-emerald-700">
                    CV déverrouillé · Sans filigrane
                  </span>
                  <h1 className="mt-0.5 text-lg font-bold text-[#0F172A] font-display">
                    {linkDoc.title}
                  </h1>
                  <p className="mt-1 text-xs text-[#64748B]">
                    Téléchargez vos fichiers finaux ou personnalisez les couleurs et le design.
                  </p>
                </div>

                {/* Primary PDF & Word Download Buttons */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-bold text-[#0F172A]">Fichiers prêts à télécharger :</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                    >
                      {exporting === 'pdf' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Download className="w-4 h-4 shrink-0" />
                      )}
                      Télécharger en PDF
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadWord}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-3 text-xs sm:text-sm font-bold text-white shadow-sm active:scale-[0.98] transition-all duration-200 min-h-[46px] whitespace-nowrap"
                    >
                      {exporting === 'word' ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 shrink-0" />
                      )}
                      Télécharger en Word
                    </button>
                  </div>
                </div>

                {/* Customized Export Buttons */}
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <p className="text-xs font-bold text-[#0F172A]">
                    Exporter avec votre aperçu / couleur actuelle :
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadCustomizedPdf}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#C9A24D] text-[#0F172A] bg-[#C9A24D]/14 px-3 py-2.5 text-xs font-semibold hover:bg-[#C9A24D]/24 active:scale-[0.98] transition-all duration-200 min-h-[42px]"
                    >
                      {exporting === 'pdf' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4 text-[#9A7420]" />
                      )}
                      PDF personnalisé
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadCustomizedWord}
                      disabled={exporting !== null}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 text-[#0F172A] bg-white px-3 py-2.5 text-xs font-semibold hover:bg-[#F8FAFC] active:scale-[0.98] transition-all duration-200 min-h-[42px]"
                    >
                      {exporting === 'word' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <FileText className="w-4 h-4" />
                      )}
                      Word personnalisé
                    </button>
                  </div>
                </div>

                {/* Color & Design Customization after unlock */}
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                      <Palette className="w-4 h-4 text-[#9A7420]" />
                      Modifier les couleurs et le design
                    </span>
                    {savedNotice && <span className="text-[11px] text-emerald-700">{savedNotice}</span>}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {ACCENT_PALETTE.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        onClick={() => handleUpdateAppearance(linkDoc.templateId, c.hex)}
                        className={`w-8 h-8 rounded-xl border-2 flex items-center justify-center transition-transform duration-200 ${
                          linkDoc.accentColor.toLowerCase() === c.hex.toLowerCase()
                            ? 'border-[#0F172A] scale-105'
                            : 'border-white shadow-xs'
                        }`}
                        style={{ backgroundColor: c.hex }}
                        title={c.name}
                      >
                        {linkDoc.accentColor.toLowerCase() === c.hex.toLowerCase() && (
                          <Check className="w-3.5 h-3.5 text-white" />
                        )}
                      </button>
                    ))}
                  </div>

                  <select
                    value={linkDoc.templateId}
                    onChange={(e) => handleUpdateAppearance(e.target.value, linkDoc.accentColor)}
                    className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2 text-xs font-medium text-[#0F172A] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({tpl.tag})
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Live CV Preview */}
        <div className="lg:col-span-7">
          <CvRenderer
            cv={linkDoc.cvData}
            layout={activeTemplate.layout}
            accentColor={linkDoc.accentColor}
            hasPhoto={activeTemplate.hasPhoto || Boolean(linkDoc.cvData.photoDataUrl)}
            showWatermark={!isUnlocked}
            cvRef={cvRef}
          />
        </div>
      </div>
    </div>
  );
};
