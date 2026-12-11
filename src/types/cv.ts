export type TemplateCategory =
  | 'Standards'
  | 'Ultra pro'
  | 'Recommandés'
  | 'Demandés'
  | 'Tendances';

export type TemplateLayout =
  | 'classic-serif'
  | 'ats-clean'
  | 'two-col-left'
  | 'two-col-right'
  | 'top-banner'
  | 'split-header'
  | 'photo-circle-left'
  | 'photo-square-top'
  | 'timeline-pro'
  | 'swiss-grid'
  | 'card-sections'
  | 'creative-ribbon';

export type CvFontFamily = 'sans' | 'serif' | 'display';

export type CvFontSize = 10 | 11 | 12 | 13 | 14 | 16;

export type CvFormat = 'fr_afrique' | 'canada' | 'international_en';

export type CvLanguage = 'fr' | 'en';

export type InternationalZone = 'usa' | 'uk_europe';

export type CvPageFormat = 'a4' | 'letter';

export type CurrencyCode = 'FCFA' | 'EUR' | 'USD';

export interface CommerceSettings {
  primaryCurrency: CurrencyCode;
  secondaryCurrencies: CurrencyCode[];
  fcfaPerEur: number;
  fcfaPerUsd: number;
  paymentMethodsText: string;
  whatsappNumber: string;
  paymentNote?: string;
  updatedAt?: unknown;
}

export interface CvExperience {
  role: string;
  company: string;
  period: string;
  location: string;
  highlights: string[];
}

export interface CvEducation {
  degree: string;
  school: string;
  period: string;
  details: string;
}

export interface CvProject {
  title: string;
  role: string;
  period: string;
  description: string;
}

export interface CvData {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  website: string;
  photoDataUrl?: string;
  fontFamily?: CvFontFamily;
  fontSize?: CvFontSize;
  cvFormat?: CvFormat;
  cvLanguage?: CvLanguage;
  englishTranslationValidated?: boolean;
  internationalZone?: InternationalZone;
  pageFormat?: CvPageFormat;
  summary: string;
  experiences: CvExperience[];
  education: CvEducation[];
  skills: string[];
  skillLevels?: { name: string; level: number }[];
  qualities?: string[];
  languages: string[];
  certifications: string[];
  projects?: CvProject[];
  interests?: string[];
}

export interface CvTemplate {
  id: string;
  name: string;
  category: TemplateCategory;
  tag: string;
  layout: TemplateLayout;
  accentColor: string;
  hasPhoto: boolean;
  isAts: boolean;
  isCustom?: boolean;
  active?: boolean;
}

export interface SlideItem {
  id: string;
  imageUrl: string;
  caption: string;
  stepLabel: string;
}

export interface HomeSettings {
  heroTitle: string;
  heroSubtitle: string;
  helpTitle: string;
  helpContent: string;
  publicAppUrl?: string;
  slides: SlideItem[];
  updatedAt?: unknown;
}

export type OfferKind = 'cv' | 'cover_letter' | 'pack' | 'full_pack' | 'english_cv' | 'other';

export type CoverLetterLayout =
  | 'classic'
  | 'modern-header'
  | 'sidebar-accent'
  | 'executive-framed';

export interface OfferItem {
  id: string;
  title: string;
  description: string;
  priceLabel: string;
  priceAmount: number;
  features: string[];
  active: boolean;
  archived?: boolean;
  archivedAt?: unknown;
  includeWord: boolean;
  includeCoverLetter: boolean;
  includeInterviewPrep?: boolean;
  includeAdaptations?: boolean;
  includeEnglishCv?: boolean;
  badgeLabel?: string;
  offerKind?: OfferKind;
  sortOrder: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OffersMetaDoc {
  deletedDefaultIds: string[];
  seededDefaultsOnce?: boolean;
  updatedAt?: unknown;
}

export interface OfferBackupSnapshotItem {
  id: string;
  title: string;
  description: string;
  priceLabel: string;
  priceAmount: number;
  features: string[];
  active: boolean;
  archived?: boolean;
  includeWord: boolean;
  includeCoverLetter: boolean;
  includeInterviewPrep?: boolean;
  includeAdaptations?: boolean;
  includeEnglishCv?: boolean;
  badgeLabel?: string;
  offerKind?: OfferKind;
  sortOrder: number;
}

export interface OfferBackupDoc {
  id: string;
  reason: string;
  offerCount: number;
  offersSnapshot: OfferBackupSnapshotItem[];
  deletedDefaultIds?: string[];
  createdByEmail?: string;
  createdAt?: unknown;
}

export interface AdaptationSettings {
  includedAdaptations: number;
  rechargePriceAmount: number;
  maxRecharges: number;
  updatedAt?: unknown;
}

export interface AdaptationLogEntry {
  id?: string;
  action:
    | 'admin_add'
    | 'admin_remove'
    | 'admin_unlimited'
    | 'client_adapt'
    | 'client_recharge_request';
  delta: number;
  balanceAfter: number;
  note: string;
  userId?: string;
  createdAt?: unknown;
}

export interface UserCvDoc {
  id: string;
  userId: string;
  title: string;
  templateId: string;
  accentColor: string;
  status: 'locked' | 'unlocked';
  offerId?: string;
  fontSize?: CvFontSize;
  cvData: CvData;
  coverLetter?: string;
  coverLetterLayout?: CoverLetterLayout;
  atsScore?: number;
  adaptationsRemaining?: number;
  rechargesUsed?: number;
  unlimitedAdaptations?: boolean;
  rechargeRequested?: boolean;
  rechargeRequestedAt?: unknown;
  userEmail?: string;
  countedInStats?: boolean;
  includedCoverLetterUnlocked?: boolean;
  interviewUnlocked?: boolean;
  englishCvData?: CvData;
  englishCvUnlocked?: boolean;
  activeDisplayLang?: CvLanguage;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PrivateLinkDoc {
  token: string;
  clientName: string;
  title: string;
  status: 'locked' | 'unlocked';
  templateId: string;
  accentColor: string;
  offerId?: string;
  offerLabel?: string;
  priceLabel?: string;
  fontSize?: CvFontSize;
  cvData: CvData;
  coverLetter?: string;
  coverLetterLayout?: CoverLetterLayout;
  hasPdfFile?: boolean;
  hasWordFile?: boolean;
  pdfFileName?: string;
  wordFileName?: string;
  ownerUid?: string;
  clientEditedAt?: unknown;
  adaptationsRemaining?: number;
  rechargesUsed?: number;
  unlimitedAdaptations?: boolean;
  rechargeRequested?: boolean;
  rechargeRequestedAt?: unknown;
  revoked?: boolean;
  revokedAt?: unknown;
  expiresAt?: unknown;
  replacedByToken?: string;
  replacedFromToken?: string;
  countedInStats?: boolean;
  includedCoverLetterUnlocked?: boolean;
  interviewUnlocked?: boolean;
  englishCvData?: CvData;
  englishCvUnlocked?: boolean;
  activeDisplayLang?: CvLanguage;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicStatsDoc {
  startingCvCount: number;
  realCvCount: number;
  whatsappCommunityUrl: string;
  updatedAt?: unknown;
}

export interface UnlockedClientDoc {
  id: string;
  sourceType: 'privateLink' | 'userCv';
  sourceId: string;
  clientName: string;
  clientEmail: string;
  templateId: string;
  templateName: string;
  unlockedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface JobAdaptationExperienceDiff {
  index: number;
  role: string;
  company: string;
  beforeHighlights: string[];
  afterHighlights: string[];
  reason: string;
}

export interface JobAdaptationProposal {
  proposedHeadline?: {
    before: string;
    after: string;
    reason: string;
  } | null;
  proposedSummary?: {
    before: string;
    after: string;
    reason: string;
  } | null;
  proposedSkills?: {
    before: string[];
    after: string[];
    addedKeywords: string[];
    reason: string;
  } | null;
  proposedExperiences: JobAdaptationExperienceDiff[];
  coverLetter?: string;
  matchedKeywords: string[];
  missingKeywords: string[];
  adaptationSummary: string;
}

export interface AdaptedOfferDoc {
  id: string;
  userId: string;
  cvKind: 'userCv' | 'privateLink';
  cvId: string;
  cvTitle: string;
  jobTitle: string;
  jobOfferText: string;
  adaptationSummary: string;
  matchedKeywords: string[];
  missingKeywords: string[];
  coverLetter?: string;
  appliedChangesCount: number;
  createdAt?: unknown;
}

export interface UnlockedFileDoc {
  fileType: 'pdf' | 'word';
  fileName: string;
  mimeType: string;
  storageUrl?: string;
  base64Data?: string;
}

export interface AtsReport {
  overallScore: number;
  readabilityScore: number;
  keywordScore: number;
  impactScore: number;
  verdict: string;
  strengths: string[];
  improvements: string[];
  checklist: { label: string; passed: boolean }[];
}

export interface InterviewSettings {
  includedEvaluations: number;
  rechargePriceAmount: number;
  evaluationsPerRecharge: number;
  updatedAt?: unknown;
}

export interface InterviewPracticalTips {
  preparation: string[];
  punctuality: string[];
  attire: string[];
  attitude: string[];
}

export interface InterviewQuestion {
  id: string;
  category: string;
  question: string;
  whyAsked?: string;
  answerStructure?: string;
  isBehavioral?: boolean;
  sampleAnswer: string;
  tip: string;
}

export interface InterviewFeedback {
  score: number;
  feedback: string;
  strengths?: string[];
  improvements?: string[];
  improvedAnswer: string;
  keyTip: string;
}

export interface InterviewEvaluationEntry {
  questionId: string;
  question: string;
  userAnswer: string;
  score: number;
  feedback: string;
  strengths: string[];
  improvements: string[];
  improvedAnswer: string;
  keyTip: string;
  evaluatedAt: string;
}

export interface InterviewSessionDoc {
  id: string;
  userId: string;
  userEmail?: string;
  clientName?: string;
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
  evaluations?: Record<string, InterviewEvaluationEntry>;
  evaluationsRemaining?: number;
  evaluationsUsed?: number;
  unlimitedEvaluations?: boolean;
  rechargeRequested?: boolean;
  rechargeRequestedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CoverLetterFormData {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  targetJobTitle: string;
  companyName: string;
  recipientName: string;
  recipientRole: string;
  jobOfferText: string;
  clientBackground: string;
  keyStrengths: string;
  importedCvSummary?: string;
  letterDate?: string;
  subjectLine: string;
  salutation: string;
  bodyParagraphs: string[];
  closingFormula: string;
}

export interface CoverLetterDoc {
  id: string;
  userId: string;
  isGuest?: boolean;
  title: string;
  layout: CoverLetterLayout;
  accentColor: string;
  fontFamily: CvFontFamily;
  status: 'locked' | 'unlocked';
  offerId?: string;
  formData: CoverLetterFormData;
  userEmail?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PromoPricingMode = 'fixed_prices' | 'percent_discount' | 'fixed_discount';

export interface PromoCodeDoc {
  id: string;
  code: string;
  hmacHex: string;
  active: boolean;
  pricingMode: PromoPricingMode;
  fixedOfferPrices?: Record<string, number>;
  applicableOfferIds?: string[];
  discountValue?: number;
  startAt?: string | null;
  endAt?: string | null;
  maxTotalUses?: number | null;
  maxUsesPerClient?: number | null;
  usedCount?: number;
  description?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PromoOfferQuote {
  normalPriceAmount: number;
  appliedPriceAmount: number;
  discountAmount: number;
  applicable: boolean;
}

export interface PromoQuoteResult {
  valid: boolean;
  code: string;
  offerId: string;
  offerTitle: string;
  normalPriceAmount: number;
  appliedPriceAmount: number;
  discountAmount: number;
  offerPrices?: Record<string, PromoOfferQuote>;
  error?: string;
}

export interface PaymentOrderDoc {
  id: string;
  userId: string;
  clientName?: string;
  clientContact?: string;
  userEmail?: string;
  targetType?: 'userCv' | 'coverLetter' | 'privateLink' | 'other';
  cvId: string;
  coverLetterId?: string;
  offerId: string;
  offerTitle: string;
  normalPriceAmount?: number;
  appliedPriceAmount?: number;
  discountAmount?: number;
  promoCode?: string;
  priceLabel: string;
  method: string;
  status?: 'pending' | 'unlocked' | 'cancelled';
  serverSeal?: string;
  unlockedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

