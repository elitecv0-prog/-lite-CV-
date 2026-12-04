import type { User } from 'firebase/auth';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import type {
  InterviewPracticalTips,
  InterviewQuestion,
  InterviewSessionDoc,
  InterviewSettings,
} from '../types/cv';

export async function generateInterviewPrepFromServer(params: {
  cvData: unknown;
  jobOffer: string;
}): Promise<{
  pitch60s: string;
  questions: InterviewQuestion[];
  questionsForRecruiter: string[];
  practicalTips: InterviewPracticalTips;
}> {
  const res = await fetch('/api/ai/interview-prep', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      cvData: params.cvData,
      jobOffer: params.jobOffer,
    }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: string;
    pitch60s?: string;
    questions?: InterviewQuestion[];
    questionsForRecruiter?: string[];
    practicalTips?: InterviewPracticalTips;
  };
  if (!res.ok) {
    throw new Error(
      json.error ||
        "Le service de préparation à l'entretien est très sollicité en ce moment. Réessayez dans un instant."
    );
  }
  const questions = Array.isArray(json.questions) ? json.questions : [];
  if (questions.length === 0) {
    throw new Error(
      "Le service de préparation à l'entretien est très sollicité en ce moment. Réessayez dans un instant."
    );
  }
  return {
    pitch60s: typeof json.pitch60s === 'string' ? json.pitch60s : '',
    questions,
    questionsForRecruiter: Array.isArray(json.questionsForRecruiter)
      ? json.questionsForRecruiter
      : [],
    practicalTips: json.practicalTips || {
      preparation: [],
      punctuality: [],
      attire: [],
      attitude: [],
    },
  };
}

export async function persistInterviewSession(params: {
  user: User;
  interviewSettings: InterviewSettings;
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
}): Promise<InterviewSessionDoc> {
  const safeCvTitle = (params.cvTitle || 'Mon CV').trim().slice(0, 140) || 'Mon CV';
  const safeJobTitle = (params.jobTitle || 'Entretien ciblé').trim().slice(0, 140) || 'Entretien ciblé';
  const rawOffer = params.jobOfferText.trim();
  const safeJobOfferText = (
    rawOffer.length >= 10
      ? rawOffer
      : `Préparation d’entretien ciblée pour : ${safeJobTitle}`
  ).slice(0, 12000);
  const safeQuestions = params.questions.slice(0, 12);
  const safePitch = (params.pitch60s || '').trim().slice(0, 5000);
  const safeRecruiter = (params.questionsForRecruiter || [])
    .filter((q) => typeof q === 'string' && q.trim().length > 0)
    .slice(0, 10);
  const includedEvaluations = Math.max(
    0,
    Math.min(500, Math.round(params.interviewSettings.includedEvaluations))
  );

  const payload = {
    userId: params.user.uid,
    ...(params.user.email ? { userEmail: params.user.email.trim().slice(0, 180) } : {}),
    ...(params.user.displayName
      ? { clientName: params.user.displayName.trim().slice(0, 140) }
      : {}),
    ...(params.cvKind ? { cvKind: params.cvKind } : {}),
    ...(params.cvId ? { cvId: params.cvId.slice(0, 128) } : {}),
    cvTitle: safeCvTitle,
    ...(params.adaptedOfferId ? { adaptedOfferId: params.adaptedOfferId.slice(0, 128) } : {}),
    jobTitle: safeJobTitle,
    jobOfferText: safeJobOfferText,
    ...(safePitch ? { pitch60s: safePitch } : {}),
    questions: safeQuestions,
    ...(safeRecruiter.length > 0 ? { questionsForRecruiter: safeRecruiter } : {}),
    ...(params.practicalTips ? { practicalTips: params.practicalTips } : {}),
    evaluations: {},
    evaluationsRemaining: includedEvaluations,
    evaluationsUsed: 0,
    unlimitedEvaluations: false,
    rechargeRequested: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const created = await addDoc(
    collection(db, 'users', params.user.uid, 'interviewSessions'),
    payload
  );

  return {
    id: created.id,
    userId: params.user.uid,
    userEmail: params.user.email || undefined,
    clientName: params.user.displayName || undefined,
    cvKind: params.cvKind,
    cvId: params.cvId,
    cvTitle: safeCvTitle,
    adaptedOfferId: params.adaptedOfferId,
    jobTitle: safeJobTitle,
    jobOfferText: safeJobOfferText,
    pitch60s: safePitch,
    questions: safeQuestions,
    questionsForRecruiter: safeRecruiter,
    practicalTips: params.practicalTips,
    evaluations: {},
    evaluationsRemaining: includedEvaluations,
    evaluationsUsed: 0,
    unlimitedEvaluations: false,
    rechargeRequested: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}
