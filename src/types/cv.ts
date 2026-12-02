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

export interface OfferItem {
  id: string;
  title: string;
  description: string;
  priceLabel: string;
  priceAmount: number;
  features: string[];
  active: boolean;
  includeWord: boolean;
  includeCoverLetter: boolean;
  sortOrder: number;
}

export interface UserCvDoc {
  id: string;
  userId: string;
  title: string;
  templateId: string;
  accentColor: string;
  status: 'locked' | 'unlocked';
  offerId?: string;
  cvData: CvData;
  coverLetter?: string;
  atsScore?: number;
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
  offerLabel?: string;
  priceLabel?: string;
  cvData: CvData;
  hasPdfFile?: boolean;
  hasWordFile?: boolean;
  pdfFileName?: string;
  wordFileName?: string;
  ownerUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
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

export interface InterviewQuestion {
  id: string;
  category: string;
  question: string;
  sampleAnswer: string;
  tip: string;
}

export interface InterviewFeedback {
  score: number;
  feedback: string;
  improvedAnswer: string;
  keyTip: string;
}
