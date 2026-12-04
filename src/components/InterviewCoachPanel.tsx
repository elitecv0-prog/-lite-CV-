import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  Download,
  HelpCircle,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Mic,
  MicOff,
  RefreshCw,
  Shirt,
  Smile,
  Sparkles,
  ThumbsUp,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { downloadInterviewPrepPdf } from '../lib/exportInterviewPdf';
import { buildWhatsAppUrl, formatCurrencyAmount } from '../lib/pricing';
import type {
  CommerceSettings,
  CvData,
  InterviewEvaluationEntry,
  InterviewPracticalTips,
  InterviewQuestion,
  InterviewSessionDoc,
  InterviewSettings,
} from '../types/cv';

export interface InterviewPrepDraft {
  cvKind?: 'userCv' | 'privateLink';
  cvId?: string;
  cvTitle: string;
  adaptedOfferId?: string;
  jobTitle: string;
  jobOfferText: string;
  pitch60s?: string;
  questions: InterviewQuestion[];
  questionsForRecruiter?: string[];
  practicalTips?: InterviewPracticalTips;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function renderSampleAnswerWithHighlights(text: string): React.ReactNode {
  const marker = 'Complétez avec votre propre expérience';
  if (!text.includes(marker)) {
    return text;
  }
  const parts = text.split(marker);
  return (
    <>
      {parts.map((part, idx) => (
        <React.Fragment key={idx}>
          {part}
          {idx < parts.length - 1 && (
            <span className="inline-block rounded-md bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[11px] font-bold text-amber-900 mx-0.5">
              {marker}
            </span>
          )}
        </React.Fragment>
      ))}
    </>
  );
}

interface InterviewCoachPanelProps {
  user: User | null;
  cvData: CvData;
  commerce: CommerceSettings;
  interviewSettings: InterviewSettings;
  session: InterviewSessionDoc | null;
  draft?: InterviewPrepDraft | null;
  onRequireAuth?: () => void;
  onSaveDraftToSpace?: () => Promise<InterviewSessionDoc | null>;
  onSessionUpdated?: (patch: Partial<InterviewSessionDoc>) => void;
}

export const InterviewCoachPanel: React.FC<InterviewCoachPanelProps> = ({
  user,
  cvData,
  commerce,
  interviewSettings,
  session,
  draft,
  onRequireAuth,
  onSaveDraftToSpace,
  onSessionUpdated,
}) => {
  const activeData = session || draft;
  const questions = useMemo(() => activeData?.questions || [], [activeData?.questions]);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [answersByQuestion, setAnswersByQuestion] = useState<Record<string, string>>({});
  const [localEvaluations, setLocalEvaluations] = useState<
    Record<string, InterviewEvaluationEntry>
  >({});
  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState('');
  const [pitchCopied, setPitchCopied] = useState(false);
  const [savingToSpace, setSavingToSpace] = useState(false);
  const [requestingRecharge, setRequestingRecharge] = useState(false);
  const [rechargeNotice, setRechargeNotice] = useState('');

  // Voice dictation state
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);
  const [listeningKey, setListeningKey] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  // Sync selected question when switching session/draft
  useEffect(() => {
    if (questions.length > 0) {
      const firstKey = (questions[0].id || 'q_1').replace(/[^a-zA-Z0-9_-]/g, '_');
      setSelectedKey(firstKey);
    } else {
      setSelectedKey('');
    }
    setEvalError('');
    setVoiceError('');
    setLocalEvaluations({});
    setRechargeNotice('');
  }, [session?.id, draft?.jobTitle, questions]);

  // Stop voice dictation on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  if (!activeData || questions.length === 0) {
    return null;
  }

  const mergedEvaluations: Record<string, InterviewEvaluationEntry> = {
    ...(session?.evaluations || {}),
    ...localEvaluations,
  };

  const includedDefault = Math.max(0, interviewSettings.includedEvaluations);
  const unlimitedEvaluations = Boolean(session?.unlimitedEvaluations);
  const evaluationsRemaining = session
    ? typeof session.evaluationsRemaining === 'number'
      ? session.evaluationsRemaining
      : includedDefault
    : includedDefault;
  const isQuotaExhausted = Boolean(session && !unlimitedEvaluations && evaluationsRemaining <= 0);
  const rechargePriceLabel = formatCurrencyAmount(
    interviewSettings.rechargePriceAmount,
    commerce.primaryCurrency
  );

  const handleToggleDictation = (qKey: string) => {
    setVoiceError('');
    if (listeningKey === qKey) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListeningKey(null);
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError('La dictée vocale n’est pas disponible sur ce navigateur.');
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'fr-FR';
      recognition.continuous = true;
      recognition.interimResults = false;

      recognition.onresult = (event) => {
        let addedTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result?.isFinal && result[0]?.transcript) {
            addedTranscript += `${result[0].transcript.trim()} `;
          }
        }
        if (addedTranscript.trim()) {
          setAnswersByQuestion((prev) => {
            const existing = (prev[qKey] || '').trim();
            const combined = existing
              ? `${existing} ${addedTranscript.trim()}`
              : addedTranscript.trim();
            return { ...prev, [qKey]: combined };
          });
        }
      };

      recognition.onerror = (event) => {
        if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
          setVoiceError('Accès au microphone refusé. Autorisez le micro dans votre navigateur ou saisissez votre réponse au clavier.');
        } else if (event?.error !== 'aborted' && event?.error !== 'no-speech') {
          setVoiceError('Dictée vocale interrompue. Vous pouvez continuer au clavier.');
        }
        setListeningKey(null);
      };

      recognition.onend = () => {
        setListeningKey((current) => (current === qKey ? null : current));
      };

      recognitionRef.current = recognition;
      setListeningKey(qKey);
      recognition.start();
    } catch {
      setListeningKey(null);
      setVoiceError('Impossible de démarrer la dictée vocale sur cet appareil.');
    }
  };

  const handleEvaluateAnswer = async (q: InterviewQuestion, qKey: string) => {
    if (!user) {
      onRequireAuth?.();
      return;
    }

    let activeSession = session;
    if (!activeSession && onSaveDraftToSpace) {
      setSavingToSpace(true);
      try {
        activeSession = await onSaveDraftToSpace();
      } finally {
        setSavingToSpace(false);
      }
    }

    if (!activeSession) {
      setEvalError(
        'Enregistrez d’abord cette fiche dans votre espace client pour activer vos évaluations.'
      );
      return;
    }

    if (isQuotaExhausted) return;

    const currentAnswer = (answersByQuestion[qKey] || mergedEvaluations[qKey]?.userAnswer || '').trim();
    if (currentAnswer.length < 5) {
      setEvalError('Rédigez ou dictez votre réponse (quelques mots minimum) avant de lancer l’évaluation.');
      return;
    }

    if (listeningKey) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListeningKey(null);
    }

    setEvalError('');
    setEvaluating(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch('/api/ai/interview-feedback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          sessionId: activeSession.id,
          questionId: qKey,
          cvData,
          jobOffer: activeSession.jobOfferText,
          question: q.question,
          userAnswer: currentAnswer,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<InterviewEvaluationEntry> & {
        error?: string;
        evaluationsRemaining?: number;
        evaluationsUsed?: number;
        unlimitedEvaluations?: boolean;
        evaluations?: Record<string, InterviewEvaluationEntry>;
      };

      if (!res.ok) {
        setEvalError(
          json.error ||
            "Le service d'évaluation est très sollicité en ce moment. Réessayez dans un instant."
        );
        return;
      }

      const entry: InterviewEvaluationEntry = {
        questionId: qKey,
        question: q.question,
        userAnswer: currentAnswer,
        score: typeof json.score === 'number' ? json.score : 6,
        feedback: json.feedback || '',
        strengths: Array.isArray(json.strengths) ? json.strengths : [],
        improvements: Array.isArray(json.improvements) ? json.improvements : [],
        improvedAnswer: json.improvedAnswer || currentAnswer,
        keyTip: json.keyTip || '',
        evaluatedAt: json.evaluatedAt || new Date().toISOString(),
      };

      setLocalEvaluations((prev) => ({
        ...prev,
        [qKey]: entry,
      }));

      onSessionUpdated?.({
        evaluations: json.evaluations || { ...mergedEvaluations, [qKey]: entry },
        ...(typeof json.evaluationsRemaining === 'number'
          ? { evaluationsRemaining: json.evaluationsRemaining }
          : {}),
        ...(typeof json.evaluationsUsed === 'number'
          ? { evaluationsUsed: json.evaluationsUsed }
          : {}),
        ...(typeof json.unlimitedEvaluations === 'boolean'
          ? { unlimitedEvaluations: json.unlimitedEvaluations }
          : {}),
      });
    } catch {
      setEvalError(
        "Le service d'évaluation est très sollicité en ce moment. Réessayez dans un instant ; votre réponse reste conservée."
      );
    } finally {
      setEvaluating(false);
    }
  };

  const handleRequestEvaluationRecharge = async () => {
    if (!user || !session || session.rechargeRequested || !isQuotaExhausted) return;
    setRequestingRecharge(true);
    setRechargeNotice('');
    try {
      await updateDoc(doc(db, 'users', user.uid, 'interviewSessions', session.id), {
        rechargeRequested: true,
        rechargeRequestedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      onSessionUpdated?.({ rechargeRequested: true });
      setRechargeNotice('Demande enregistrée ! Envoyez votre preuve de paiement sur WhatsApp.');
    } catch {
      setRechargeNotice('Impossible d’enregistrer la demande. Contactez notre équipe sur WhatsApp.');
    } finally {
      setRequestingRecharge(false);
    }
  };

  const handleDownloadPdf = () => {
    downloadInterviewPrepPdf({
      cvTitle: activeData.cvTitle,
      jobTitle: activeData.jobTitle,
      pitch60s: activeData.pitch60s,
      questions,
      questionsForRecruiter: activeData.questionsForRecruiter,
      practicalTips: activeData.practicalTips,
      evaluations: mergedEvaluations,
    });
  };

  const whatsappRechargeMsg = session
    ? `Bonjour Elite CV, je souhaite recharger mes évaluations d'entretien pour l'offre « ${session.jobTitle} » (CV : ${session.cvTitle} · Réf : ${session.id}). Tarif : ${rechargePriceLabel} (+${interviewSettings.evaluationsPerRecharge} évaluations). Voici ma preuve de paiement.`
    : '';

  return (
    <div className="space-y-5">
      {/* Top Action & Quota Header */}
      <div className="rounded-2xl bg-[#0F172A] text-white border border-[#C9A24D]/45 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-lg bg-[#C9A24D]/20 border border-[#C9A24D]/50 px-2 py-0.5 text-[11px] font-bold text-[#E2C275]">
              <Sparkles className="w-3 h-3" />
              Fiche gratuite incluse
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-slate-200 font-mono-tabular">
              {unlimitedEvaluations
                ? 'Évaluations illimitées'
                : `Évaluations restantes : ${evaluationsRemaining}/${includedDefault}`}
            </span>
          </div>
          <h3 className="text-base sm:text-lg font-bold text-white font-display truncate">
            {activeData.jobTitle}
          </h3>
          <p className="text-xs text-slate-300 truncate">CV utilisé : {activeData.cvTitle}</p>
        </div>

        <button
          type="button"
          onClick={handleDownloadPdf}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all shrink-0"
        >
          <Download className="w-4 h-4 shrink-0" />
          Télécharger ma fiche de préparation
        </button>
      </div>

      {/* Save-to-space prompt if previewing before sign-in */}
      {(!user || !session) && (
        <div className="rounded-2xl border border-[#C9A24D]/55 bg-[#C9A24D]/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5 min-w-0 flex-1">
            <p className="text-xs font-bold text-[#0F172A]">
              {!user
                ? 'Connectez-vous pour enregistrer cette fiche et utiliser vos 5 évaluations incluses'
                : 'Enregistrez cette préparation dans « Mon espace » pour activer le mode entraînement'}
            </p>
            <p className="text-[11px] text-[#64748B]">
              Votre fiche complète et votre historique d’évaluations restent sauvegardés par offre.
            </p>
          </div>
          <button
            type="button"
            disabled={savingToSpace}
            onClick={() => {
              if (!user) {
                onRequireAuth?.();
              } else if (onSaveDraftToSpace) {
                setSavingToSpace(true);
                void onSaveDraftToSpace().finally(() => setSavingToSpace(false));
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-3.5 py-2 text-xs font-bold text-[#C9A24D] transition-all shrink-0"
          >
            {savingToSpace && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {!user ? 'Créer / Ouvrir Mon espace' : 'Enregistrer dans Mon espace'}
          </button>
        </div>
      )}

      {/* 60-Second Self Pitch */}
      {activeData.pitch60s && (
        <div className="rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-5 space-y-2.5 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#9A7420]" />
              <h4 className="text-sm font-bold text-[#0F172A] font-display">
                Votre présentation en 60 secondes
              </h4>
            </div>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(activeData.pitch60s || '');
                setPitchCopied(true);
                setTimeout(() => setPitchCopied(false), 2000);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
            >
              <Copy className="w-3 h-3 text-[#9A7420]" />
              {pitchCopied ? 'Copié' : 'Copier'}
            </button>
          </div>
          <p className="text-xs sm:text-sm text-[#0F172A] leading-relaxed bg-[#F8FAFC] border border-slate-200/75 rounded-xl p-3.5">
            {activeData.pitch60s}
          </p>
        </div>
      )}

      {/* 10 Probable Questions + Training Mode */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm sm:text-base font-bold text-[#0F172A] font-display">
            Questions probables ({questions.length}) & Mode entraînement
          </h4>
          <span className="text-[11px] text-[#64748B]">
            Touchez une question pour lire la structure et vous entraîner
          </span>
        </div>

        <div className="space-y-2.5">
          {questions.map((q, idx) => {
            const qKey = (q.id || `q_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_');
            const isOpen = selectedKey === qKey;
            const savedEval = mergedEvaluations[qKey];
            const currentText =
              answersByQuestion[qKey] ?? savedEval?.userAnswer ?? '';
            const isListeningHere = listeningKey === qKey;
            const hasStarMethod =
              Boolean(q.isBehavioral) ||
              (q.answerStructure || '').toUpperCase().includes('STAR');

            return (
              <div
                key={qKey}
                className={`rounded-2xl border transition-all ${
                  isOpen
                    ? 'border-[#C9A24D] bg-white shadow-sm'
                    : 'border-slate-200/90 bg-white hover:border-slate-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedKey(isOpen ? '' : qKey);
                    setEvalError('');
                    setVoiceError('');
                  }}
                  className="w-full p-4 flex items-start justify-between gap-3 text-left"
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-[#0F172A] bg-[#F8FAFC] border border-slate-200 rounded-md px-2 py-0.5">
                        #{idx + 1} · {q.category || 'Entretien'}
                      </span>
                      {hasStarMethod && (
                        <span className="text-[11px] font-semibold text-[#8A661A] bg-[#C9A24D]/15 border border-[#C9A24D]/40 rounded-md px-2 py-0.5">
                          Méthode STAR
                        </span>
                      )}
                      {savedEval && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5 font-mono-tabular">
                          <CheckCircle2 className="w-3 h-3" />
                          Évaluée : {savedEval.score}/10
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm font-bold text-[#0F172A] leading-snug">
                      {q.question}
                    </p>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0 mt-1" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0 mt-1" />
                  )}
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pt-1 border-t border-slate-100 space-y-4">
                    {/* Prep Details */}
                    <div className="grid grid-cols-1 gap-2.5 text-xs">
                      {q.whyAsked && (
                        <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/75 p-3">
                          <p className="font-bold text-[#0F172A]">Pourquoi le recruteur la pose</p>
                          <p className="mt-1 text-[#334155] leading-relaxed">{q.whyAsked}</p>
                        </div>
                      )}

                      {q.answerStructure && (
                        <div className="rounded-xl bg-[#C9A24D]/10 border border-[#C9A24D]/40 p-3">
                          <p className="font-bold text-[#0F172A]">
                            Structure d’une bonne réponse
                            {hasStarMethod ? ' (Méthode STAR)' : ''}
                          </p>
                          <p className="mt-1 text-[#0F172A] leading-relaxed">
                            {q.answerStructure}
                          </p>
                        </div>
                      )}

                      <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/75 p-3">
                        <p className="font-bold text-[#0F172A]">
                          Exemple de réponse basé sur votre CV réel
                        </p>
                        <p className="mt-1 text-[#0F172A] leading-relaxed whitespace-pre-line">
                          {renderSampleAnswerWithHighlights(q.sampleAnswer)}
                        </p>
                        {q.tip && (
                          <p className="mt-2 pt-2 border-t border-slate-200/70 text-[11px] font-semibold text-[#8A661A]">
                            Conseil clé : {q.tip}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Training Mode */}
                    <div className="rounded-xl border border-slate-200 bg-[#F8FAFC]/70 p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <MessageSquare className="w-4 h-4 text-[#9A7420]" />
                          <p className="text-xs font-bold text-[#0F172A]">
                            Mode entraînement — Votre réponse
                          </p>
                        </div>
                        {speechSupported && (
                          <button
                            type="button"
                            onClick={() => handleToggleDictation(qKey)}
                            disabled={evaluating}
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold transition-all ${
                              isListeningHere
                                ? 'bg-rose-600 text-white shadow-xs'
                                : 'border border-slate-200 bg-white text-[#0F172A] hover:border-[#C9A24D]'
                            }`}
                          >
                            {isListeningHere ? (
                              <>
                                <MicOff className="w-3.5 h-3.5" />
                                Arrêter la dictée
                              </>
                            ) : (
                              <>
                                <Mic className="w-3.5 h-3.5 text-[#9A7420]" />
                                Dicter ma réponse
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      {isListeningHere && (
                        <p className="text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                          Écoute en cours en français… Parlez clairement près du micro.
                        </p>
                      )}

                      {voiceError && (
                        <p className="text-[11px] font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                          {voiceError}
                        </p>
                      )}

                      <textarea
                        rows={4}
                        value={currentText}
                        onChange={(e) =>
                          setAnswersByQuestion((prev) => ({ ...prev, [qKey]: e.target.value }))
                        }
                        placeholder="Rédigez ou dictez ici votre propre réponse pour recevoir une évaluation sur 10 et une version améliorée..."
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs text-[#0F172A] focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none"
                      />

                      {evalError && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                            <p className="text-xs font-medium text-rose-800">{evalError}</p>
                          </div>
                          {!isQuotaExhausted && (
                            <button
                              type="button"
                              onClick={() => void handleEvaluateAnswer(q, qKey)}
                              disabled={evaluating}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-[11px] font-bold text-white shrink-0"
                            >
                              <RefreshCw className="w-3 h-3" />
                              Réessayer
                            </button>
                          )}
                        </div>
                      )}

                      {isQuotaExhausted ? (
                        <div className="space-y-3">
                          <button
                            type="button"
                            disabled
                            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-200 text-slate-600 px-4 py-3 text-xs font-bold cursor-not-allowed min-h-[44px]"
                          >
                            <Lock className="w-4 h-4 shrink-0" />
                            <span>
                              Vos évaluations incluses sont utilisées. Rechargez pour continuer.
                            </span>
                          </button>

                          <div className="rounded-xl border border-[#C9A24D]/55 bg-[#C9A24D]/8 p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-xs font-bold text-[#0F172A]">
                                Recharger +{interviewSettings.evaluationsPerRecharge} évaluations
                              </p>
                              <span className="text-xs font-extrabold text-[#0F172A] font-mono-tabular">
                                {rechargePriceLabel}
                              </span>
                            </div>
                            <div className="rounded-xl bg-white border border-slate-200 p-2.5 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                              {commerce.paymentMethodsText}
                            </div>
                            {commerce.paymentNote && (
                              <p className="text-[11px] text-[#64748B]">{commerce.paymentNote}</p>
                            )}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <a
                                href={buildWhatsAppUrl(commerce.whatsappNumber, whatsappRechargeMsg)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2.5 text-xs font-semibold text-white min-h-[42px]"
                              >
                                <MessageCircle className="w-4 h-4 shrink-0" />
                                Envoyer la preuve sur WhatsApp
                              </a>
                              <button
                                type="button"
                                onClick={() => void handleRequestEvaluationRecharge()}
                                disabled={requestingRecharge || Boolean(session?.rechargeRequested)}
                                className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#C9A24D] bg-white hover:bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-bold text-[#0F172A] disabled:opacity-60 min-h-[42px]"
                              >
                                {requestingRecharge ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Coins className="w-4 h-4 text-[#9A7420]" />
                                )}
                                {session?.rechargeRequested ? 'Paiement signalé' : "J'ai payé"}
                              </button>
                            </div>
                            {rechargeNotice && (
                              <p className="text-[11px] font-semibold text-emerald-800">
                                {rechargeNotice}
                              </p>
                            )}
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={evaluating || savingToSpace}
                          onClick={() => void handleEvaluateAnswer(q, qKey)}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs font-bold text-[#C9A24D] shadow-sm disabled:opacity-50 min-h-[42px]"
                        >
                          {evaluating || savingToSpace ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              Évaluation en cours...
                            </>
                          ) : (
                            <>
                              <Award className="w-4 h-4" />
                              Évaluer ma réponse
                            </>
                          )}
                        </button>
                      )}

                      {/* Evaluation Result */}
                      {savedEval && (
                        <div className="rounded-xl border border-emerald-200 bg-white p-3.5 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center justify-center rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-xs font-extrabold font-mono-tabular">
                                Note : {savedEval.score} / 10
                              </span>
                              <span className="text-xs font-bold text-[#0F172A]">
                                Retour du coach
                              </span>
                            </div>
                          </div>

                          <p className="text-xs text-[#0F172A] leading-relaxed">
                            {savedEval.feedback}
                          </p>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                            {savedEval.strengths?.length > 0 && (
                              <div className="rounded-xl bg-emerald-50/70 border border-emerald-200/80 p-3 space-y-1">
                                <p className="font-bold text-emerald-900 flex items-center gap-1">
                                  <ThumbsUp className="w-3.5 h-3.5" />
                                  Points forts
                                </p>
                                <ul className="space-y-1 text-emerald-950 list-disc pl-4">
                                  {savedEval.strengths.map((s, i) => (
                                    <li key={i}>{s}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {savedEval.improvements?.length > 0 && (
                              <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3 space-y-1">
                                <p className="font-bold text-amber-950">Points à améliorer</p>
                                <ul className="space-y-1 text-amber-950 list-disc pl-4">
                                  {savedEval.improvements.map((imp, i) => (
                                    <li key={i}>{imp}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>

                          <div className="rounded-xl bg-[#F8FAFC] border border-slate-200 p-3 space-y-1">
                            <p className="text-xs font-bold text-[#0F172A]">
                              Version améliorée à partir de votre réponse
                            </p>
                            <p className="text-xs text-[#0F172A] leading-relaxed whitespace-pre-line">
                              {savedEval.improvedAnswer}
                            </p>
                            {savedEval.keyTip && (
                              <p className="text-[11px] font-semibold text-[#8A661A] pt-1">
                                À retenir : {savedEval.keyTip}
                              </p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* 5 Questions to Ask the Recruiter */}
      {activeData.questionsForRecruiter && activeData.questionsForRecruiter.length > 0 && (
        <div className="rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-5 space-y-3 shadow-2xs">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[#9A7420]" />
            <h4 className="text-sm font-bold text-[#0F172A] font-display">
              {activeData.questionsForRecruiter.length} questions pertinentes à poser au recruteur
            </h4>
          </div>
          <ol className="space-y-2 text-xs text-[#0F172A]">
            {activeData.questionsForRecruiter.map((rq, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 rounded-xl bg-[#F8FAFC] border border-slate-200/75 p-2.5"
              >
                <span className="w-5 h-5 rounded-md bg-[#0F172A] text-[#C9A24D] text-[11px] font-bold flex items-center justify-center shrink-0 font-mono-tabular">
                  {idx + 1}
                </span>
                <span className="leading-relaxed">{rq}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Practical Tips: Preparation, Punctuality, Attire, Attitude */}
      {activeData.practicalTips && (
        <div className="rounded-2xl bg-white border border-slate-200/90 p-4 sm:p-5 space-y-3 shadow-2xs">
          <h4 className="text-sm font-bold text-[#0F172A] font-display">
            Conseils pratiques pour réussir votre passage
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            {[
              {
                title: 'Préparation',
                items: activeData.practicalTips.preparation,
                icon: Sparkles,
              },
              {
                title: 'Ponctualité',
                items: activeData.practicalTips.punctuality,
                icon: Clock,
              },
              {
                title: 'Tenue',
                items: activeData.practicalTips.attire,
                icon: Shirt,
              },
              {
                title: 'Attitude',
                items: activeData.practicalTips.attitude,
                icon: Smile,
              },
            ]
              .filter((b) => Array.isArray(b.items) && b.items.length > 0)
              .map((block) => {
                const Icon = block.icon;
                return (
                  <div
                    key={block.title}
                    className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-3 space-y-1.5"
                  >
                    <p className="font-bold text-[#0F172A] flex items-center gap-1.5">
                      <Icon className="w-3.5 h-3.5 text-[#9A7420]" />
                      {block.title}
                    </p>
                    <ul className="space-y-1 text-[#334155] list-disc pl-4 leading-relaxed">
                      {block.items.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Honest Disclaimer */}
      <p className="text-[11px] text-center text-[#64748B] px-2">
        Préparation générée uniquement à partir de votre CV réel et de vos propres réponses. Elite CV
        ne promet ni ne garantit l’issue d’un recrutement.
      </p>
    </div>
  );
};
