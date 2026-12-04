import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  FileUp,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { DEFAULT_INTERVIEW_SETTINGS } from '../data/templates';
import { fileToBase64 } from '../lib/exportCv';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  generateInterviewPrepFromServer,
  persistInterviewSession,
} from '../lib/interviewSessions';
import { buildWhatsAppUrl, formatCurrencyAmount } from '../lib/pricing';
import {
  AdaptationSettings,
  CommerceSettings,
  CvData,
  InterviewSessionDoc,
  InterviewSettings,
  JobAdaptationProposal,
} from '../types/cv';
import { InterviewCoachPanel, InterviewPrepDraft } from './InterviewCoachPanel';

export interface AdaptationQuotaView {
  adaptationsRemaining: number;
  rechargesUsed: number;
  unlimitedAdaptations: boolean;
  rechargeRequested: boolean;
}

interface JobAdaptationPanelProps {
  cvData: CvData;
  cvTitle: string;
  cvRef: { kind: 'privateLink'; id: string } | { kind: 'userCv'; id: string | null };
  quota: AdaptationQuotaView;
  adaptationSettings: AdaptationSettings;
  interviewSettings?: InterviewSettings;
  commerce: CommerceSettings;
  user: User | null;
  onEnsureUserCvId?: () => Promise<string | null>;
  onRequireAuth?: () => void;
  onApplyAcceptedChanges: (updates: {
    cvPatch: Partial<CvData>;
    coverLetter?: string;
  }) => Promise<void>;
  onAdaptationApplied?: (info: {
    cvKind: 'userCv' | 'privateLink';
    cvId: string;
    cvTitle: string;
    jobOfferText: string;
    proposal: JobAdaptationProposal;
    appliedChangesCount: number;
  }) => Promise<string | void>;
}

type ChangeDecision = 'pending' | 'accepted' | 'rejected';

export const JobAdaptationPanel: React.FC<JobAdaptationPanelProps> = ({
  cvData,
  cvTitle,
  cvRef,
  quota,
  adaptationSettings,
  interviewSettings = DEFAULT_INTERVIEW_SETTINGS,
  commerce,
  user,
  onEnsureUserCvId,
  onRequireAuth,
  onApplyAcceptedChanges,
  onAdaptationApplied,
}) => {
  const [jobOffer, setJobOffer] = useState('');
  const [extractingOffer, setExtractingOffer] = useState(false);
  const [adapting, setAdapting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [requestingRecharge, setRequestingRecharge] = useState(false);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  const [proposal, setProposal] = useState<JobAdaptationProposal | null>(null);
  const [decisions, setDecisions] = useState<Record<string, ChangeDecision>>({});
  const [includeCoverLetter, setIncludeCoverLetter] = useState(true);

  // Post-adaptation Interview Prep state
  const [lastAdaptedOffer, setLastAdaptedOffer] = useState<{
    cvDataSnapshot: CvData;
    cvTitle: string;
    jobTitle: string;
    jobOfferText: string;
    adaptedOfferId?: string;
  } | null>(null);
  const [prepLoading, setPrepLoading] = useState(false);
  const [prepError, setPrepError] = useState('');
  const [prepSession, setPrepSession] = useState<InterviewSessionDoc | null>(null);
  const [prepDraft, setPrepDraft] = useState<InterviewPrepDraft | null>(null);

  // If an anonymous client generated an interview prep draft and then signed in, persist it automatically
  useEffect(() => {
    if (!user || !prepDraft || prepSession) return;
    let cancelled = false;
    void persistInterviewSession({
      user,
      interviewSettings,
      ...prepDraft,
    })
      .then((saved) => {
        if (!cancelled) {
          setPrepSession(saved);
          setPrepDraft(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, prepDraft, prepSession, interviewSettings]);

  const maxRecharges = adaptationSettings.maxRecharges;
  const rechargePriceLabel = formatCurrencyAmount(
    adaptationSettings.rechargePriceAmount,
    commerce.primaryCurrency
  );

  const isUnlimited = quota.unlimitedAdaptations;
  const isQuotaExhausted = !isUnlimited && quota.adaptationsRemaining <= 0;
  const isMaxRechargeReached = !isUnlimited && quota.rechargesUsed >= maxRecharges;

  const handleImportOfferFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setExtractingOffer(true);
    try {
      const base64Data = await fileToBase64(file);
      const res = await fetch('/api/ai/extract-job-offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Impossible de lire ce fichier.');
      setJobOffer(json.jobOfferText || '');
      setStatusNotice(`Offre importée (${file.name}). Vérifiez le texte puis lancez l’adaptation.`);
      setTimeout(() => setStatusNotice(''), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la lecture de l’offre.');
    } finally {
      setExtractingOffer(false);
    }
  };

  const handleRunAdaptation = async () => {
    if (isQuotaExhausted) return;

    if (jobOffer.trim().length < 15) {
      setError('Collez le texte de l’offre d’emploi ou importez un fichier (au moins quelques lignes).');
      return;
    }

    setError('');
    setStatusNotice('');

    let targetId = cvRef.id;
    let bearer = '';

    if (cvRef.kind === 'userCv') {
      if (!user) {
        onRequireAuth?.();
        setError('Connectez-vous à votre compte pour suivre vos adaptations incluses.');
        return;
      }
      if (!targetId && onEnsureUserCvId) {
        setAdapting(true);
        targetId = await onEnsureUserCvId();
      }
      if (!targetId) {
        setAdapting(false);
        setError('Enregistrez d’abord votre CV dans votre compte avant d’adapter à une offre.');
        return;
      }
      bearer = await user.getIdToken();
    } else if (!targetId) {
      setError('Lien privé introuvable.');
      return;
    }

    setAdapting(true);
    try {
      const res = await fetch('/api/ai/adapt-cv', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify({
          cvData,
          jobOffer,
          cvRef: { kind: cvRef.kind, id: targetId },
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Adaptation impossible pour le moment.');
      }

      const nextProposal = json.proposal as JobAdaptationProposal;
      setProposal(nextProposal);

      const initialDecisions: Record<string, ChangeDecision> = {};
      if (nextProposal.proposedHeadline) initialDecisions.headline = 'pending';
      if (nextProposal.proposedSummary) initialDecisions.summary = 'pending';
      if (nextProposal.proposedSkills) initialDecisions.skills = 'pending';
      (nextProposal.proposedExperiences || []).forEach((exp) => {
        initialDecisions[`exp-${exp.index}`] = 'pending';
      });
      setDecisions(initialDecisions);
      setIncludeCoverLetter(Boolean(nextProposal.coverLetter));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’adaptation.');
    } finally {
      setAdapting(false);
    }
  };

  const setDecision = (key: string, val: ChangeDecision) => {
    setDecisions((prev) => ({ ...prev, [key]: val }));
  };

  const changeKeys = Object.keys(decisions);
  const acceptedKeys = changeKeys.filter((k) => decisions[k] === 'accepted');

  const handleAcceptAll = () => {
    const next: Record<string, ChangeDecision> = {};
    for (const k of changeKeys) next[k] = 'accepted';
    setDecisions(next);
  };

  const handleRejectAll = () => {
    setProposal(null);
    setDecisions({});
    setStatusNotice('Propositions refusées. Votre CV reste inchangé.');
    setTimeout(() => setStatusNotice(''), 3000);
  };

  const handleApplySelected = async () => {
    if (!proposal) return;
    setApplying(true);
    setError('');
    try {
      const patch: Partial<CvData> = {};
      if (decisions.headline === 'accepted' && proposal.proposedHeadline) {
        patch.headline = proposal.proposedHeadline.after;
      }
      if (decisions.summary === 'accepted' && proposal.proposedSummary) {
        patch.summary = proposal.proposedSummary.after;
      }
      if (decisions.skills === 'accepted' && proposal.proposedSkills) {
        patch.skills = proposal.proposedSkills.after;
      }

      const expChanges = (proposal.proposedExperiences || []).filter(
        (exp) => decisions[`exp-${exp.index}`] === 'accepted'
      );
      if (expChanges.length > 0) {
        const nextExps = cvData.experiences.map((e) => ({ ...e, highlights: [...e.highlights] }));
        for (const ch of expChanges) {
          if (nextExps[ch.index]) {
            nextExps[ch.index] = {
              ...nextExps[ch.index],
              highlights: ch.afterHighlights,
            };
          }
        }
        patch.experiences = nextExps;
      }

      const updatedCvSnapshot: CvData = {
        ...cvData,
        ...patch,
      };
      const appliedOfferText = jobOffer.trim();
      const firstLine = appliedOfferText.split('\n').map((s) => s.trim()).find(Boolean) || '';
      const derivedJobTitle =
        proposal.proposedHeadline?.after ||
        (firstLine.length >= 3 ? firstLine.slice(0, 110) : 'Poste visé');

      await onApplyAcceptedChanges({
        cvPatch: patch,
        ...(includeCoverLetter && proposal.coverLetter ? { coverLetter: proposal.coverLetter } : {}),
      });

      let recordedOfferId: string | undefined;
      if (onAdaptationApplied && cvRef.id) {
        try {
          const maybeId = await onAdaptationApplied({
            cvKind: cvRef.kind,
            cvId: cvRef.id,
            cvTitle: cvTitle || cvData.fullName || 'Mon CV',
            jobOfferText: appliedOfferText,
            proposal,
            appliedChangesCount: acceptedKeys.length,
          });
          if (typeof maybeId === 'string' && maybeId) {
            recordedOfferId = maybeId;
          }
        } catch {
          // Non-blocking history recording
        }
      }

      setLastAdaptedOffer({
        cvDataSnapshot: updatedCvSnapshot,
        cvTitle: cvTitle || cvData.fullName || 'Mon CV',
        jobTitle: derivedJobTitle,
        jobOfferText: appliedOfferText,
        adaptedOfferId: recordedOfferId,
      });
      setPrepSession(null);
      setPrepDraft(null);
      setPrepError('');

      setProposal(null);
      setDecisions({});
      setStatusNotice('Modifications acceptées appliquées et enregistrées dans votre CV.');
      setTimeout(() => setStatusNotice(''), 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de l’application des changements.');
    } finally {
      setApplying(false);
    }
  };

  const handlePrepareInterviewFromAdaptation = async () => {
    if (!lastAdaptedOffer) return;
    setPrepError('');
    setPrepLoading(true);
    try {
      const generated = await generateInterviewPrepFromServer({
        cvData: lastAdaptedOffer.cvDataSnapshot,
        jobOffer: lastAdaptedOffer.jobOfferText,
      });
      const draft: InterviewPrepDraft = {
        cvKind: cvRef.kind,
        cvId: cvRef.id || undefined,
        cvTitle: lastAdaptedOffer.cvTitle,
        adaptedOfferId: lastAdaptedOffer.adaptedOfferId,
        jobTitle: lastAdaptedOffer.jobTitle,
        jobOfferText: lastAdaptedOffer.jobOfferText,
        pitch60s: generated.pitch60s,
        questions: generated.questions,
        questionsForRecruiter: generated.questionsForRecruiter,
        practicalTips: generated.practicalTips,
      };
      if (user) {
        const saved = await persistInterviewSession({
          user,
          interviewSettings,
          ...draft,
        });
        setPrepSession(saved);
        setPrepDraft(null);
      } else {
        setPrepSession(null);
        setPrepDraft(draft);
      }
    } catch (err) {
      setPrepError(
        err instanceof Error
          ? err.message
          : "Le service de préparation à l'entretien est très sollicité en ce moment. Réessayez dans un instant."
      );
    } finally {
      setPrepLoading(false);
    }
  };

  const handleRequestRecharge = async () => {
    if (quota.rechargeRequested || isMaxRechargeReached || isUnlimited) return;

    let targetId = cvRef.id;
    if (cvRef.kind === 'userCv') {
      if (!user) {
        onRequireAuth?.();
        return;
      }
      if (!targetId && onEnsureUserCvId) {
        targetId = await onEnsureUserCvId();
      }
      if (!targetId) return;
    }
    if (!targetId) return;

    setRequestingRecharge(true);
    setError('');
    const colName = cvRef.kind === 'privateLink' ? 'privateLinks' : 'userCvs';
    try {
      await updateDoc(doc(db, colName, targetId), {
        rechargeRequested: true,
        rechargeRequestedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await addDoc(collection(db, colName, targetId, 'adaptationLogs'), {
        action: 'client_recharge_request',
        delta: 0,
        balanceAfter: 0,
        note: `Demande de recharge envoyée (${rechargePriceLabel})`,
        ...(user?.uid ? { userId: user.uid } : {}),
        createdAt: serverTimestamp(),
      });
      setStatusNotice('Demande enregistrée ! Envoyez votre preuve de paiement sur WhatsApp.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `${colName}/${targetId}`);
    } finally {
      setRequestingRecharge(false);
    }
  };

  const rechargeWhatsappMsg = `Bonjour Elite CV, je souhaite recharger les adaptations pour mon CV « ${cvTitle || cvData.fullName || 'Mon CV'} » (Réf : ${cvRef.id || 'compte'}). Tarif recharge : ${rechargePriceLabel}. Voici ma preuve de paiement.`;
  const supportWhatsappMsg = `Bonjour Elite CV, j'ai atteint la limite de recharges (${quota.rechargesUsed}/${maxRecharges}) sur mon CV « ${cvTitle || cvData.fullName || 'Mon CV'} » (Réf : ${cvRef.id || 'compte'}). Je souhaite contacter l'assistance.`;

  return (
    <div className="space-y-4">
      {/* Visible Quota Counter */}
      <div className="rounded-xl border border-[#C9A24D]/45 bg-[#C9A24D]/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#9A7420] shrink-0" />
          <p className="text-xs font-bold text-[#0F172A]">
            {isUnlimited
              ? 'Adaptations illimitées · Déblocage exceptionnel'
              : `Adaptations restantes : ${quota.adaptationsRemaining} · Recharges : ${quota.rechargesUsed}/${maxRecharges}`}
          </p>
        </div>
        {quota.rechargeRequested && !isUnlimited && quota.adaptationsRemaining === 0 && (
          <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 border border-amber-300 rounded-lg px-2 py-0.5">
            Recharge en attente de validation
          </span>
        )}
      </div>

      {/* Quota Exhausted / Recharge / Limit Reached State */}
      {isQuotaExhausted ? (
        isMaxRechargeReached ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-bold text-rose-900">
                  Limite de recharges atteinte ({quota.rechargesUsed}/{maxRecharges})
                </p>
                <p className="text-xs text-rose-800 leading-relaxed">
                  L’adaptation à l’offre d’emploi est désormais verrouillée pour ce CV. Contactez
                  notre assistance sur WhatsApp si vous avez besoin d’un déblocage exceptionnel.
                </p>
              </div>
            </div>
            <a
              href={buildWhatsAppUrl(commerce.whatsappNumber, supportWhatsappMsg)}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white shadow-sm min-h-[44px]"
            >
              <MessageCircle className="w-4 h-4" />
              Contacter l’assistance sur WhatsApp
            </a>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              disabled
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-200 text-slate-600 px-4 py-3 text-xs font-bold cursor-not-allowed min-h-[44px]"
            >
              <Lock className="w-4 h-4 shrink-0" />
              <span>
                Vos adaptations incluses sont utilisées. Rechargez pour {rechargePriceLabel}.
              </span>
            </button>

            <div className="rounded-2xl border border-[#C9A24D]/55 bg-[#C9A24D]/8 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#0F172A]">Comment payer la recharge</p>
                <span className="text-xs font-extrabold text-[#0F172A] font-mono-tabular">
                  {rechargePriceLabel}
                </span>
              </div>
              <div className="rounded-xl bg-white border border-slate-200 p-2.5 text-xs text-[#0F172A] whitespace-pre-line leading-relaxed">
                {commerce.paymentMethodsText}
              </div>
              {commerce.paymentNote && (
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  {commerce.paymentNote}
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={buildWhatsAppUrl(commerce.whatsappNumber, rechargeWhatsappMsg)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3.5 py-2.5 text-xs font-semibold text-white shadow-sm min-h-[44px]"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  Envoyer la preuve sur WhatsApp
                </a>
                <button
                  type="button"
                  onClick={handleRequestRecharge}
                  disabled={requestingRecharge || quota.rechargeRequested}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#C9A24D] bg-white hover:bg-[#F8FAFC] px-3.5 py-2.5 text-xs font-bold text-[#0F172A] disabled:opacity-60 min-h-[44px]"
                >
                  {requestingRecharge ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[#9A7420]" />
                  )}
                  {quota.rechargeRequested ? 'Paiement signalé' : "J'ai payé"}
                </button>
              </div>
            </div>
          </div>
        )
      ) : (
        /* Active Adaptation Input */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-semibold text-[#0F172A]">
              Offre d’emploi ciblée
            </label>
            <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:border-[#C9A24D]/60 hover:bg-[#F8FAFC] transition-colors">
              {extractingOffer ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9A7420]" />
              ) : (
                <FileUp className="w-3.5 h-3.5 text-[#9A7420]" />
              )}
              Importer une offre (PDF, Word, image)
              <input
                type="file"
                accept=".pdf,.docx,.txt,image/*"
                onChange={handleImportOfferFile}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            rows={4}
            value={jobOffer}
            onChange={(e) => setJobOffer(e.target.value)}
            placeholder="Collez ici l’annonce complète (titre du poste, missions, profil recherché) ou importez un fichier ci-dessus..."
            className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] px-3 py-2.5 text-xs text-[#0F172A] placeholder:text-[#64748B] focus:bg-white focus:border-[#C9A24D] focus:ring-2 focus:ring-[#C9A24D]/35 outline-none transition-all duration-200"
          />

          <button
            type="button"
            onClick={handleRunAdaptation}
            disabled={adapting || extractingOffer}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#C9A24D] hover:bg-[#B8903D] px-4 py-3 text-xs sm:text-sm font-bold text-[#0F172A] shadow-sm active:scale-[0.98] transition-all duration-200 disabled:opacity-50 min-h-[44px]"
          >
            {adapting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            Adapter à une offre d’emploi
          </button>
        </div>
      )}

      {error && (
        <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
          {error}
        </p>
      )}

      {statusNotice && (
        <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5">
          {statusNotice}
        </p>
      )}

      {/* Proposal Review Cards: Client accepts or refuses each change individually */}
      {proposal && (
        <div className="rounded-2xl border border-[#C9A24D]/60 bg-white p-4 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h4 className="text-sm font-bold text-[#0F172A] font-display">
                Changements proposés à partir de votre vrai CV
              </h4>
              <p className="text-[11px] text-[#64748B] mt-0.5">{proposal.adaptationSummary}</p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleAcceptAll}
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Tout accepter
              </button>
              <button
                type="button"
                onClick={handleRejectAll}
                className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
              >
                Tout refuser
              </button>
            </div>
          </div>

          {proposal.matchedKeywords.length > 0 && (
            <p className="text-xs text-[#0F172A]">
              <strong>Mots-clés déjà présents / valorisés :</strong>{' '}
              {proposal.matchedKeywords.join(', ')}
            </p>
          )}
          {proposal.missingKeywords.length > 0 && (
            <p className="text-xs text-[#64748B]">
              <strong>Exigences de l’offre absentes de votre parcours (non inventées) :</strong>{' '}
              {proposal.missingKeywords.join(', ')}
            </p>
          )}

          <div className="space-y-3">
            {proposal.proposedHeadline && (
              <ProposalDiffCard
                title="Intitulé du poste"
                reason={proposal.proposedHeadline.reason}
                beforeText={proposal.proposedHeadline.before || '(Vide)'}
                afterText={proposal.proposedHeadline.after}
                decision={decisions.headline || 'pending'}
                onAccept={() => setDecision('headline', 'accepted')}
                onReject={() => setDecision('headline', 'rejected')}
              />
            )}

            {proposal.proposedSummary && (
              <ProposalDiffCard
                title="Profil professionnel (Résumé)"
                reason={proposal.proposedSummary.reason}
                beforeText={proposal.proposedSummary.before || '(Vide)'}
                afterText={proposal.proposedSummary.after}
                decision={decisions.summary || 'pending'}
                onAccept={() => setDecision('summary', 'accepted')}
                onReject={() => setDecision('summary', 'rejected')}
              />
            )}

            {proposal.proposedSkills && (
              <ProposalDiffCard
                title="Compétences réorganisées"
                reason={proposal.proposedSkills.reason}
                beforeText={proposal.proposedSkills.before.join(' · ') || '(Aucune)'}
                afterText={proposal.proposedSkills.after.join(' · ')}
                extraBadge={
                  proposal.proposedSkills.addedKeywords.length > 0
                    ? `Mots-clés déduits de vos expériences : ${proposal.proposedSkills.addedKeywords.join(', ')}`
                    : undefined
                }
                decision={decisions.skills || 'pending'}
                onAccept={() => setDecision('skills', 'accepted')}
                onReject={() => setDecision('skills', 'rejected')}
              />
            )}

            {(proposal.proposedExperiences || []).map((exp) => {
              const key = `exp-${exp.index}`;
              return (
                <ProposalDiffCard
                  key={key}
                  title={`Expérience : ${exp.role || 'Poste'}${exp.company ? ` — ${exp.company}` : ''}`}
                  reason={exp.reason}
                  beforeText={exp.beforeHighlights.map((h) => `• ${h}`).join('\n') || '(Aucun point)'}
                  afterText={exp.afterHighlights.map((h) => `• ${h}`).join('\n')}
                  decision={decisions[key] || 'pending'}
                  onAccept={() => setDecision(key, 'accepted')}
                  onReject={() => setDecision(key, 'rejected')}
                />
              );
            })}

            {proposal.coverLetter && (
              <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 space-y-2">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span className="text-xs font-bold text-[#0F172A]">
                    Lettre de motivation générée (à joindre au CV)
                  </span>
                  <input
                    type="checkbox"
                    checked={includeCoverLetter}
                    onChange={(e) => setIncludeCoverLetter(e.target.checked)}
                  />
                </label>
                <p className="text-[11px] text-[#0F172A] whitespace-pre-line leading-relaxed max-h-40 overflow-y-auto bg-white border border-slate-200 rounded-lg p-2.5">
                  {proposal.coverLetter}
                </p>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-[#64748B]">
              {acceptedKeys.length} / {changeKeys.length} changement(s) accepté(s)
            </span>
            <button
              type="button"
              onClick={handleApplySelected}
              disabled={applying || (acceptedKeys.length === 0 && !includeCoverLetter)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-45 min-h-[42px]"
            >
              {applying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4 text-[#C9A24D]" />}
              Appliquer les changements acceptés
            </button>
          </div>
        </div>
      )}

      {/* Post-Adaptation Interview Prep Callout & Coach */}
      {lastAdaptedOffer && (
        <div className="rounded-2xl border border-[#C9A24D]/65 bg-white p-4 space-y-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0 flex-1">
              <p className="text-xs font-bold uppercase tracking-wider text-[#8A661A]">
                Étape suivante recommandée
              </p>
              <h4 className="text-sm font-bold text-[#0F172A] font-display">
                Préparer l’entretien pour « {lastAdaptedOffer.jobTitle} »
              </h4>
              <p className="text-[11px] text-[#64748B]">
                Fiche gratuite incluse (présentation 60s, 10 questions probables, méthode STAR, PDF) +{' '}
                {interviewSettings.includedEvaluations} évaluations offertes.
              </p>
            </div>
            <button
              type="button"
              disabled={prepLoading}
              onClick={() => void handlePrepareInterviewFromAdaptation()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F172A] hover:bg-[#1E293B] px-4 py-2.5 text-xs font-bold text-[#C9A24D] shadow-sm disabled:opacity-50 min-h-[42px] shrink-0"
            >
              {prepLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Préparation en cours...
                </>
              ) : (
                <>
                  <MessageSquare className="w-4 h-4" />
                  Préparer l’entretien
                </>
              )}
            </button>
          </div>

          {prepError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <p className="text-xs font-medium text-rose-800">{prepError}</p>
              </div>
              <button
                type="button"
                disabled={prepLoading}
                onClick={() => void handlePrepareInterviewFromAdaptation()}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-[11px] font-bold text-white shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                Réessayer
              </button>
            </div>
          )}

          {(prepSession || prepDraft) && (
            <InterviewCoachPanel
              user={user}
              cvData={lastAdaptedOffer.cvDataSnapshot}
              commerce={commerce}
              interviewSettings={interviewSettings}
              session={prepSession}
              draft={prepDraft}
              onRequireAuth={onRequireAuth}
              onSaveDraftToSpace={
                user && prepDraft
                  ? async () => {
                      const saved = await persistInterviewSession({
                        user,
                        interviewSettings,
                        ...prepDraft,
                      });
                      setPrepSession(saved);
                      setPrepDraft(null);
                      return saved;
                    }
                  : undefined
              }
              onSessionUpdated={(patch) =>
                setPrepSession((prev) => (prev ? { ...prev, ...patch } : prev))
              }
            />
          )}
        </div>
      )}
    </div>
  );
};

function ProposalDiffCard({
  title,
  reason,
  beforeText,
  afterText,
  extraBadge,
  decision,
  onAccept,
  onReject,
}: {
  title: string;
  reason: string;
  beforeText: string;
  afterText: string;
  extraBadge?: string;
  decision: ChangeDecision;
  onAccept: () => void;
  onReject: () => void;
}) {
  return (
    <div
      className={`rounded-xl border p-3 space-y-2 transition-colors ${
        decision === 'accepted'
          ? 'border-emerald-300 bg-emerald-50/40'
          : decision === 'rejected'
          ? 'border-slate-200 bg-slate-50 opacity-65'
          : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-[#0F172A]">{title}</p>
          <p className="text-[11px] text-[#64748B]">{reason}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onAccept}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
              decision === 'accepted'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
            }`}
          >
            <Check className="w-3 h-3" />
            Accepter
          </button>
          <button
            type="button"
            onClick={onReject}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
              decision === 'rejected'
                ? 'bg-slate-700 text-white border-slate-700'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <X className="w-3 h-3" />
            Refuser
          </button>
        </div>
      </div>

      {extraBadge && (
        <p className="text-[11px] font-medium text-[#8A661A] bg-[#C9A24D]/12 rounded-lg px-2 py-1">
          {extraBadge}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
        <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
          <p className="font-semibold text-slate-500 uppercase text-[10px] mb-1">Avant</p>
          <p className="text-slate-600 whitespace-pre-line leading-relaxed">{beforeText}</p>
        </div>
        <div className="rounded-lg bg-[#C9A24D]/8 border border-[#C9A24D]/40 p-2">
          <p className="font-semibold text-[#8A661A] uppercase text-[10px] mb-1">Proposé</p>
          <p className="text-[#0F172A] whitespace-pre-line leading-relaxed">{afterText}</p>
        </div>
      </div>
    </div>
  );
}
