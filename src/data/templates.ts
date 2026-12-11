import type {
  AdaptationSettings,
  CommerceSettings,
  CvData,
  CvTemplate,
  HomeSettings,
  InterviewSettings,
  OfferItem,
} from '../types/cv.ts';
import { PROFILES_GROUP_1 } from './profilesGroup1.ts';
import { PROFILES_GROUP_2 } from './profilesGroup2.ts';
import { PROFILES_GROUP_3 } from './profilesGroup3.ts';
import { PROFILES_GROUP_4 } from './profilesGroup4.ts';

const ALL_SAMPLE_PROFILES: Record<string, CvData> = {
  ...PROFILES_GROUP_1,
  ...PROFILES_GROUP_2,
  ...PROFILES_GROUP_3,
  ...PROFILES_GROUP_4,
};

export const ACCENT_PALETTE = [
  { name: 'Bleu Royal', hex: '#1D4ED8' },
  { name: 'Marine', hex: '#0F172A' },
  { name: 'Émeraude', hex: '#047857' },
  { name: 'Bordeaux', hex: '#9F1239' },
  { name: 'Ardoise', hex: '#334155' },
  { name: 'Cuivre', hex: '#B45309' },
  { name: 'Indigo', hex: '#4338CA' },
  { name: 'Teal', hex: '#0F766E' },
];

export const EMPTY_CV_DATA: CvData = {
  fullName: '',
  headline: '',
  email: '',
  phone: '',
  location: '',
  website: '',
  fontFamily: 'sans',
  summary: '',
  experiences: [],
  education: [],
  skills: [],
  languages: [],
  certifications: [],
  projects: [],
  interests: [],
};

export const DEFAULT_CV_DATA: CvData = PROFILES_GROUP_1['tpl-01'];

export const BUILTIN_TEMPLATES: CvTemplate[] = [
  { id: 'tpl-01', name: 'Classique Sorbonne', category: 'Standards', tag: 'Finance · ATS', layout: 'classic-serif', accentColor: '#0F172A', hasPhoto: false, isAts: true },
  { id: 'tpl-02', name: 'Direct ATS', category: 'Recommandés', tag: 'Informatique · ATS', layout: 'ats-clean', accentColor: '#1D4ED8', hasPhoto: false, isAts: true },
  { id: 'tpl-03', name: 'Horizon Deux Colonnes', category: 'Demandés', tag: 'RH · 2 colonnes', layout: 'two-col-left', accentColor: '#1D4ED8', hasPhoto: false, isAts: false },
  { id: 'tpl-04', name: 'Executive Marine', category: 'Ultra pro', tag: 'Logistique', layout: 'top-banner', accentColor: '#0F172A', hasPhoto: true, isAts: false },
  { id: 'tpl-05', name: 'Portrait Cercle', category: 'Tendances', tag: 'Droit · Photo', layout: 'photo-circle-left', accentColor: '#047857', hasPhoto: true, isAts: false },
  { id: 'tpl-06', name: 'Grille Suisse', category: 'Ultra pro', tag: 'Ingénierie · ATS', layout: 'swiss-grid', accentColor: '#1D4ED8', hasPhoto: false, isAts: true },
  { id: 'tpl-07', name: 'Chrono Carrière', category: 'Recommandés', tag: 'Marketing', layout: 'timeline-pro', accentColor: '#4338CA', hasPhoto: false, isAts: true },
  { id: 'tpl-08', name: 'Bicolore Studio', category: 'Tendances', tag: 'Santé · Photo', layout: 'split-header', accentColor: '#9F1239', hasPhoto: true, isAts: false },
  { id: 'tpl-09', name: 'Colonne Droite', category: 'Demandés', tag: 'Comptabilité', layout: 'two-col-right', accentColor: '#0F766E', hasPhoto: true, isAts: false },
  { id: 'tpl-10', name: 'Ruban Créatif', category: 'Tendances', tag: 'Design UI/UX', layout: 'creative-ribbon', accentColor: '#B45309', hasPhoto: true, isAts: false },
  { id: 'tpl-11', name: 'Blocs Clairs', category: 'Standards', tag: 'Banque · ATS', layout: 'card-sections', accentColor: '#334155', hasPhoto: false, isAts: true },
  { id: 'tpl-12', name: 'Portrait Carré', category: 'Demandés', tag: 'Commerce · Photo', layout: 'photo-square-top', accentColor: '#1D4ED8', hasPhoto: true, isAts: false },
  { id: 'tpl-13', name: 'Élite Finance', category: 'Ultra pro', tag: 'Audit · ATS', layout: 'classic-serif', accentColor: '#1E293B', hasPhoto: false, isAts: true },
  { id: 'tpl-14', name: 'Start-up Tech', category: 'Tendances', tag: 'Cloud & Tech', layout: 'two-col-left', accentColor: '#4338CA', hasPhoto: true, isAts: false },
  { id: 'tpl-15', name: 'Ingénieur ATS', category: 'Recommandés', tag: 'Industrie · ATS', layout: 'ats-clean', accentColor: '#0F766E', hasPhoto: false, isAts: true },
  { id: 'tpl-16', name: 'Consultant Senior', category: 'Ultra pro', tag: 'Conseil', layout: 'top-banner', accentColor: '#1D4ED8', hasPhoto: false, isAts: true },
  { id: 'tpl-17', name: 'Signature Bordeaux', category: 'Tendances', tag: 'Juridique', layout: 'photo-circle-left', accentColor: '#9F1239', hasPhoto: true, isAts: false },
  { id: 'tpl-18', name: 'Sobre Paris', category: 'Standards', tag: 'Architecture', layout: 'swiss-grid', accentColor: '#334155', hasPhoto: false, isAts: true },
  { id: 'tpl-19', name: 'Commerce & Vente', category: 'Demandés', tag: 'Vente B2B', layout: 'split-header', accentColor: '#047857', hasPhoto: true, isAts: false },
  { id: 'tpl-20', name: 'Parcours Santé', category: 'Standards', tag: 'Médical · ATS', layout: 'timeline-pro', accentColor: '#0F766E', hasPhoto: false, isAts: true },
  { id: 'tpl-21', name: 'Direction Générale', category: 'Ultra pro', tag: 'Direction', layout: 'two-col-right', accentColor: '#0F172A', hasPhoto: false, isAts: true },
  { id: 'tpl-22', name: 'Atelier Média', category: 'Tendances', tag: 'Communication', layout: 'creative-ribbon', accentColor: '#4338CA', hasPhoto: true, isAts: false },
  { id: 'tpl-23', name: 'Campus & Stage', category: 'Standards', tag: 'Jeune diplômé', layout: 'card-sections', accentColor: '#1D4ED8', hasPhoto: false, isAts: true },
  { id: 'tpl-24', name: 'Profil International', category: 'Recommandés', tag: 'Anglais / FR', layout: 'ats-clean', accentColor: '#0F172A', hasPhoto: false, isAts: true },
  { id: 'tpl-25', name: 'Manager Équipe', category: 'Demandés', tag: 'Management', layout: 'photo-square-top', accentColor: '#B45309', hasPhoto: true, isAts: false },
  { id: 'tpl-26', name: 'Architecte Projet', category: 'Ultra pro', tag: 'Génie Civil', layout: 'two-col-left', accentColor: '#047857', hasPhoto: true, isAts: false },
  { id: 'tpl-27', name: 'Juriste & Droit', category: 'Standards', tag: 'Droit OHADA', layout: 'classic-serif', accentColor: '#9F1239', hasPhoto: false, isAts: true },
  { id: 'tpl-28', name: 'Produit & UX', category: 'Tendances', tag: 'Product Design', layout: 'two-col-right', accentColor: '#1D4ED8', hasPhoto: true, isAts: false },
  { id: 'tpl-29', name: 'Carrière Express', category: 'Recommandés', tag: 'Rapide · ATS', layout: 'swiss-grid', accentColor: '#0F766E', hasPhoto: false, isAts: true },
  { id: 'tpl-30', name: 'Prestige Gold', category: 'Ultra pro', tag: 'Direction B2B', layout: 'top-banner', accentColor: '#B45309', hasPhoto: true, isAts: false },
  { id: 'tpl-31', name: 'RH & Talents', category: 'Demandés', tag: 'Ressources Hum.', layout: 'photo-circle-left', accentColor: '#1D4ED8', hasPhoto: true, isAts: false },
  { id: 'tpl-32', name: 'Logistique & Ops', category: 'Standards', tag: 'Supply Chain', layout: 'timeline-pro', accentColor: '#334155', hasPhoto: false, isAts: true },
];

export function getSampleCvForTemplate(templateId: string): CvData {
  return ALL_SAMPLE_PROFILES[templateId] || DEFAULT_CV_DATA;
}

export const DEFAULT_HOME_SETTINGS: HomeSettings = {
  heroTitle: 'Choisis ton CV, remplis, télécharge',
  heroSubtitle: 'Modèles professionnels compatibles ATS, import de CV existant et coaching entretien.',
  helpTitle: 'Comment fonctionne Elite CV ?',
  helpContent:
    '1. Choisissez un modèle parmi plus de 30 designs ou importez votre CV actuel (PDF, Word ou photo).\n2. Remplissez chaque rubrique étape par étape avec l’aide de l’IA si vous le souhaitez.\n3. Visualisez votre aperçu avec filigrane, réglez votre offre et recevez le déblocage rapide PDF + Word.',
  slides: [
    {
      id: 'slide-1',
      imageUrl: '/src/assets/images/slide_apply_1796149316220.jpg',
      stepLabel: '01 · Postuler',
      caption: 'CV pro prêt en quelques minutes.',
    },
    {
      id: 'slide-2',
      imageUrl: '/src/assets/images/slide_interview_1796149316159.jpg',
      stepLabel: '02 · Entretien',
      caption: 'Optimisé ATS pour les recruteurs.',
    },
    {
      id: 'slide-3',
      imageUrl: '/src/assets/images/slide_succeed_1796149316466.jpg',
      stepLabel: '03 · Réussir',
      caption: 'Téléchargement direct PDF et Word.',
    },
    {
      id: 'slide-4',
      imageUrl: '/src/assets/images/slide_mobile_cv_1796149315694.jpg',
      stepLabel: '04 · Sur mobile',
      caption: 'Créez et exportez sur téléphone.',
    },
  ],
};

export const DEFAULT_ADAPTATION_SETTINGS: AdaptationSettings = {
  includedAdaptations: 2,
  rechargePriceAmount: 500,
  maxRecharges: 3,
};

export const DEFAULT_INTERVIEW_SETTINGS: InterviewSettings = {
  includedEvaluations: 5,
  rechargePriceAmount: 500,
  evaluationsPerRecharge: 5,
};

export const DEFAULT_COMMERCE_SETTINGS: CommerceSettings = {
  primaryCurrency: 'FCFA',
  secondaryCurrencies: [],
  fcfaPerEur: 655.957,
  fcfaPerUsd: 600,
  paymentMethodsText:
    'Mobile Money (MTN / Moov) : +229 0154115223\nNom du bénéficiaire : Elite CV',
  whatsappNumber: '+229 0154115223',
  paymentNote:
    'Effectuez votre règlement puis envoyez la capture sur WhatsApp pour le déblocage immédiat de votre CV.',
};

export const DEFAULT_OFFERS: OfferItem[] = [
  {
    id: 'lettre_seule',
    title: 'Lettre de motivation seule',
    description: 'Lettre de motivation professionnelle rédigée sur mesure en PDF et Word.',
    priceLabel: '1 000 FCFA',
    priceAmount: 1000,
    features: [
      'Rédaction stricte à partir de votre parcours réel',
      '4 mises en page professionnelles personnalisables',
      'Export PDF haute définition + Word (.docx)',
    ],
    active: true,
    archived: false,
    includeWord: true,
    includeCoverLetter: true,
    includeInterviewPrep: false,
    includeAdaptations: false,
    offerKind: 'cover_letter',
    sortOrder: 1,
  },
  {
    id: 'cv_seul',
    title: 'CV seul',
    description: 'Votre CV professionnel complet sans filigrane en PDF et Word.',
    priceLabel: '1 500 FCFA',
    priceAmount: 1500,
    features: [
      'Export PDF haute définition + Word (.docx)',
      'Accès aux +30 modèles et couleurs illimitées',
      '2 adaptations à une offre d’emploi incluses',
    ],
    active: true,
    archived: false,
    includeWord: true,
    includeCoverLetter: false,
    includeInterviewPrep: false,
    includeAdaptations: true,
    offerKind: 'cv',
    sortOrder: 2,
  },
  {
    id: 'cv_adaptation',
    title: 'CV + adaptation à une offre d’emploi',
    description:
      'Votre CV au modèle choisi en PDF et Word sans filigrane, plus 1 adaptation à une offre d’emploi.',
    priceLabel: '2 000 FCFA',
    priceAmount: 2000,
    features: [
      'CV au modèle choisi en PDF haute définition + Word (.docx) sans filigrane',
      '1 adaptation à une offre d’emploi (mots-clés de l’offre, sans rien inventer)',
      'Accès aux +30 modèles et couleurs illimitées',
    ],
    active: true,
    archived: false,
    includeWord: true,
    includeCoverLetter: false,
    includeInterviewPrep: false,
    includeAdaptations: true,
    offerKind: 'cv',
    sortOrder: 3,
  },
  {
    id: 'pack_cv_lettre',
    title: 'Pack CV + lettre de motivation',
    description: 'Votre CV complet accompagné d’une lettre de motivation sur mesure assortie.',
    priceLabel: '2 000 FCFA',
    priceAmount: 2000,
    features: [
      'CV complet PDF + Word (.docx) sans filigrane',
      'Lettre de motivation sur mesure PDF + Word (.docx)',
      '2 adaptations à une offre d’emploi incluses',
    ],
    active: true,
    archived: false,
    includeWord: true,
    includeCoverLetter: true,
    includeInterviewPrep: false,
    includeAdaptations: true,
    offerKind: 'pack',
    sortOrder: 4,
  },
  {
    id: 'pack_complet',
    title: 'Pack complet',
    description:
      'CV + lettre de motivation + préparation à l’entretien (5 évaluations) + 1 adaptation incluse.',
    priceLabel: '2 500 FCFA',
    priceAmount: 2500,
    badgeLabel: 'Le plus complet',
    features: [
      'CV complet PDF + Word (.docx) sans filigrane',
      'Lettre de motivation sur mesure PDF + Word (.docx)',
      'Fiche de préparation à l’entretien avec 5 évaluations de réponses',
      '1 adaptation à une offre d’emploi incluse avec le CV',
    ],
    active: true,
    archived: false,
    includeWord: true,
    includeCoverLetter: true,
    includeInterviewPrep: true,
    includeAdaptations: true,
    offerKind: 'full_pack',
    sortOrder: 5,
  },
  {
    id: 'preparation_entretien',
    title: 'Préparation à l’entretien',
    description:
      'Fiche de préparation sur mesure (questions probables, exemples basés sur votre CV réel, conseils) et 5 évaluations de réponses.',
    priceLabel: '500 FCFA',
    priceAmount: 500,
    features: [
      'Fiche de questions probables générée à partir de l’offre d’emploi et du CV',
      'Exemples de réponses basés uniquement sur votre CV réel',
      'Conseils pratiques et présentation en 60 secondes',
      '5 évaluations détaillées de vos réponses d’entraînement',
    ],
    active: true,
    archived: false,
    includeWord: false,
    includeCoverLetter: false,
    includeInterviewPrep: true,
    includeAdaptations: false,
    offerKind: 'other',
    sortOrder: 6,
  },
  {
    id: 'cv_anglais',
    title: 'CV en anglais',
    description:
      'Traduction fidèle de votre CV en anglais professionnel (Canada, USA, UK/Europe) modifiable avant export PDF & Word.',
    priceLabel: '2 000 FCFA',
    priceAmount: 2000,
    features: [
      'Traduction complète vers l’anglais sans aucune donnée inventée',
      'Vérification et édition de chaque champ avant validation',
      'Format Letter (Canada / USA) ou A4 (UK / Europe) sans photo ni barres',
      'Export PDF haute définition + Word (.docx) sans filigrane',
    ],
    active: true,
    archived: false,
    includeWord: true,
    includeCoverLetter: false,
    includeInterviewPrep: false,
    includeAdaptations: false,
    includeEnglishCv: true,
    offerKind: 'english_cv',
    sortOrder: 7,
  },
  {
    id: 'recharge_adaptations',
    title: 'Recharge d’adaptations à une offre',
    description: 'Nouveau lot d’adaptations ciblées de votre CV depuis votre espace client.',
    priceLabel: '500 FCFA',
    priceAmount: 500,
    features: [
      'Valable pour le nombre d’adaptations défini par Elite CV',
      'Renouvelable 3 fois maximum par CV',
      'Activation rapide après confirmation de paiement',
    ],
    active: true,
    archived: false,
    includeWord: false,
    includeCoverLetter: false,
    includeInterviewPrep: false,
    includeAdaptations: true,
    offerKind: 'other',
    sortOrder: 8,
  },
  {
    id: 'recharge_evaluations',
    title: 'Recharge d’évaluations d’entretien',
    description: 'Nouveau lot d’évaluations de vos réponses d’entretien avec l’IA.',
    priceLabel: '500 FCFA',
    priceAmount: 500,
    features: [
      'Évaluation détaillée + réponse améliorée sur mesure',
      'Utilisable sur vos fiches d’entretien dans Mon espace',
      'Activation rapide après confirmation de paiement',
    ],
    active: true,
    archived: false,
    includeWord: false,
    includeCoverLetter: false,
    includeInterviewPrep: true,
    includeAdaptations: false,
    offerKind: 'other',
    sortOrder: 9,
  },
];
