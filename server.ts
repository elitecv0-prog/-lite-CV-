import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import { Packer } from 'docx';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { APP_VERSION } from './src/lib/appVersion.ts';
import { buildLayoutPreservingDocxDocument, type DocxLayoutMeta } from './src/lib/docxLayoutBuilder.ts';
import {
  deduplicateEducationAndCertifications,
  stripImportedBulletPrefix,
} from './src/lib/cvContentRules.ts';
import { postProcessTranslatedCv } from './src/lib/cvTranslationRules.ts';
import { normalizeCvFontSize } from './src/lib/cvDensity.ts';
import { DEFAULT_OFFERS } from './src/data/templates.ts';
import {
  findOfferByIdOrAlias,
  getEquivalentOfferIds,
  mergeMissingDefaultOffers,
  sanitizeOfferRecord,
} from './src/lib/pricing.ts';
import type { CurrencyCode, CvData, OfferItem } from './src/types/cv.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_NAME = 'gemini-4-hydrogen';
const FALLBACK_MODEL_NAME = 'gemini-3.1-flash-lite';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'elitecv0@gmail.com').trim().toLowerCase();

const CV_IMPORT_RETRY_DELAYS_MS = [2000, 5000, 10000] as const;
const CV_IMPORT_CALL_TIMEOUT_MS = 25000;
const CV_IMPORT_BUSY_MESSAGE =
  "Le service d'analyse est très sollicité en ce moment. Réessayez dans quelques minutes, ou collez le texte de votre CV, ou remplissez-le manuellement à l'étape suivante.";

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractAiErrorStatus(err: unknown): number | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const obj = err as Record<string, unknown>;
  if (typeof obj.status === 'number') return obj.status;
  if (typeof obj.statusCode === 'number') return obj.statusCode;
  if (typeof obj.code === 'number') return obj.code;
  const msg = obj.message ? String(obj.message) : '';
  const match = msg.match(/\b(400|401|403|404|408|429|500|502|503|504)\b/);
  return match ? Number(match[1]) : undefined;
}

function isRetryableAiError(err: unknown): boolean {
  const status = extractAiErrorStatus(err);
  if (status && [408, 429, 500, 502, 503, 504].includes(status)) {
    return true;
  }
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('429') ||
    msg.includes('unavailable') ||
    msg.includes('resource_exhausted') ||
    msg.includes('deadline_exceeded') ||
    msg.includes('overloaded') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('ai_timeout') ||
    msg.includes('empty_ai_response') ||
    msg.includes('invalid_ai_json') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('socket') ||
    msg.includes('rate limit')
  );
}

const INTERVIEW_PREP_BUSY_MESSAGE =
  "Le service de préparation à l'entretien est très sollicité en ce moment. Réessayez dans un instant.";
const INTERVIEW_FEEDBACK_BUSY_MESSAGE =
  "Le service d'évaluation est très sollicité en ce moment. Réessayez dans un instant ; votre réponse reste conservée et aucun crédit n'a été utilisé.";

interface ParsedCvAiPayload {
  readable?: boolean;
  unreadableReason?: string | null;
  cvData?: Partial<CvData>;
}

async function runAiJsonWithRetryAndFallback<T extends object>(params: {
  ai: GoogleGenAI;
  contents:
    | string
    | { parts: ({ inlineData: { mimeType: string; data: string } } | { text: string })[] };
  systemInstruction: string;
  schema: Record<string, unknown>;
  sourceLabel: string;
  timeoutMs?: number;
  logTag?: string;
}): Promise<T> {
  const {
    ai,
    contents,
    systemInstruction,
    schema,
    sourceLabel,
    timeoutMs = CV_IMPORT_CALL_TIMEOUT_MS,
    logTag = '[ai]',
  } = params;

  const callModelOnce = async (modelName: string): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const response = await Promise.race([
        ai.models.generateContent({
          model: modelName,
          contents,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: schema,
            seed: 0,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(new Error(`AI_TIMEOUT after ${timeoutMs}ms (${modelName})`));
          }, timeoutMs);
        }),
      ]);

      const rawText = (response.text || '').trim();
      if (!rawText) {
        throw new Error(`EMPTY_AI_RESPONSE (${modelName})`);
      }

      let parsed: T;
      try {
        parsed = JSON.parse(rawText) as T;
      } catch {
        throw new Error(`INVALID_AI_JSON (${modelName})`);
      }

      if (!parsed || typeof parsed !== 'object') {
        throw new Error(`EMPTY_AI_RESPONSE (${modelName})`);
      }
      return parsed;
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  let lastError: unknown = null;

  // 1. Primary model: initial attempt + up to 3 retries with increasing backoff (2s, 5s, 10s)
  for (let attempt = 0; attempt <= CV_IMPORT_RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await callModelOnce(MODEL_NAME);
    } catch (err) {
      lastError = err;
      const status = extractAiErrorStatus(err);
      console.error(`${logTag} Échec appel IA (modèle principal):`, {
        source: sourceLabel,
        model: MODEL_NAME,
        attempt: attempt + 1,
        maxAttempts: CV_IMPORT_RETRY_DELAYS_MS.length + 1,
        status: status ?? null,
        error: err instanceof Error ? err.message : String(err),
      });

      if (!isRetryableAiError(err) || attempt === CV_IMPORT_RETRY_DELAYS_MS.length) {
        break;
      }

      const waitMs = CV_IMPORT_RETRY_DELAYS_MS[attempt];
      await sleepMs(waitMs);
    }
  }

  // 2. Automatic fallback to secondary model + retry if transient error
  console.warn(`${logTag} Bascule automatique vers le modèle de secours:`, {
    source: sourceLabel,
    primaryModel: MODEL_NAME,
    fallbackModel: FALLBACK_MODEL_NAME,
  });

  const fallbackDelays = [2000];
  for (let fbAttempt = 0; fbAttempt <= fallbackDelays.length; fbAttempt++) {
    try {
      return await callModelOnce(FALLBACK_MODEL_NAME);
    } catch (err) {
      lastError = err;
      const status = extractAiErrorStatus(err);
      console.error(`${logTag} Échec appel IA (modèle de secours):`, {
        source: sourceLabel,
        model: FALLBACK_MODEL_NAME,
        attempt: fbAttempt + 1,
        maxAttempts: fallbackDelays.length + 1,
        status: status ?? null,
        error: err instanceof Error ? err.message : String(err),
      });

      if (!isRetryableAiError(err) || fbAttempt === fallbackDelays.length) {
        break;
      }

      await sleepMs(fallbackDelays[fbAttempt]);
    }
  }

  throw lastError instanceof Error ? lastError : new Error('AI generation failed after retries');
}

async function runCvExtractionWithRetryAndFallback(params: {
  ai: GoogleGenAI;
  contents:
    | string
    | { parts: ({ inlineData: { mimeType: string; data: string } } | { text: string })[] };
  systemInstruction: string;
  schema: Record<string, unknown>;
  sourceLabel: string;
}): Promise<ParsedCvAiPayload> {
  return runAiJsonWithRetryAndFallback<ParsedCvAiPayload>({
    ...params,
    logTag: '[parse-cv]',
  });
}

interface FirebaseRestConfig {
  projectId: string;
  databaseId: string;
}

let cachedFirebaseRestConfig: FirebaseRestConfig | null | undefined;

function getFirebaseRestConfig(): FirebaseRestConfig | null {
  if (cachedFirebaseRestConfig !== undefined) return cachedFirebaseRestConfig;
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      cachedFirebaseRestConfig = null;
      return null;
    }
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    const projectId = (raw.projectId || '').trim();
    const databaseId = (raw.firestoreDatabaseId || '(default)').trim();
    if (!projectId || projectId === 'remixed-project-id') {
      cachedFirebaseRestConfig = null;
      return null;
    }
    cachedFirebaseRestConfig = { projectId, databaseId };
    return cachedFirebaseRestConfig;
  } catch {
    cachedFirebaseRestConfig = null;
    return null;
  }
}

function getFirebaseAdminApp(): FirebaseAdminApp | null {
  try {
    if (getApps().length > 0) {
      return getApp();
    }
    const cfg = getFirebaseRestConfig();
    if (!cfg) return null;
    return initializeApp({ projectId: cfg.projectId });
  } catch {
    return null;
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Clé API Gemini non configurée sur le serveur.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const v = val as Record<string, unknown>;
  if ('stringValue' in v) return String(v.stringValue ?? '');
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return String(v.timestampValue ?? '');
  if ('arrayValue' in v) {
    const arr = (v.arrayValue as { values?: unknown[] } | undefined)?.values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> } | undefined)?.fields;
    if (!fields) return {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(fv);
    }
    return out;
  }
  return undefined;
}

function encodeFirestoreValue(val: unknown): Record<string, unknown> {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map(encodeFirestoreValue) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(val as Record<string, unknown>)) {
      if (fv !== undefined) {
        fields[k] = encodeFirestoreValue(fv);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

async function firestoreGetDoc(
  docPath: string,
  bearerToken?: string
): Promise<{
  exists: boolean;
  status: number;
  data?: Record<string, unknown>;
  updateTime?: string;
}> {
  const cfg = getFirebaseRestConfig();
  if (!cfg) {
    throw new Error('Configuration Firebase serveur indisponible.');
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.databaseId)}/documents/${docPath}`;
  const headers: Record<string, string> = {};
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const resp = await fetch(url, { method: 'GET', headers });
  if (resp.status === 404) {
    return { exists: false, status: 404 };
  }
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`Firestore GET failed (${resp.status}): ${errText}`) as Error & {
      httpStatus?: number;
    };
    err.httpStatus = resp.status;
    throw err;
  }
  const json = (await resp.json()) as {
    fields?: Record<string, unknown>;
    updateTime?: string;
  };
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(json.fields || {})) {
    data[k] = decodeFirestoreValue(v);
  }
  return { exists: true, status: 200, data, updateTime: json.updateTime };
}

async function firestoreCommitWrites(
  writes: unknown[],
  bearerToken?: string
): Promise<{ ok: boolean; status: number; errorText?: string }> {
  const cfg = getFirebaseRestConfig();
  if (!cfg) {
    return { ok: false, status: 500, errorText: 'Configuration Firebase serveur indisponible.' };
  }
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.databaseId)}/documents:commit`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (bearerToken) {
    headers.Authorization = `Bearer ${bearerToken}`;
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ writes }),
  });
  if (!resp.ok) {
    const errorText = await resp.text().catch(() => '');
    return { ok: false, status: resp.status, errorText };
  }
  return { ok: true, status: 200 };
}

function toPublicHttpsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.includes('ais-dev-') || trimmed.includes('ais-pre-')) {
    return '';
  }
  let normalized = trimmed;
  if (normalized.startsWith('http://') && !normalized.includes('localhost') && !normalized.includes('127.0.0.1')) {
    normalized = normalized.replace(/^http:\/\//, 'https://');
  }
  return normalized;
}

const cvDataSchema = {
  type: Type.OBJECT,
  properties: {
    fullName: { type: Type.STRING, nullable: true },
    headline: { type: Type.STRING, nullable: true },
    email: { type: Type.STRING, nullable: true },
    phone: { type: Type.STRING, nullable: true },
    location: { type: Type.STRING, nullable: true },
    website: { type: Type.STRING, nullable: true },
    summary: { type: Type.STRING, nullable: true },
    experiences: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          role: { type: Type.STRING, nullable: true },
          company: { type: Type.STRING, nullable: true },
          period: { type: Type.STRING, nullable: true },
          location: { type: Type.STRING, nullable: true },
          highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
      },
    },
    education: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          degree: { type: Type.STRING, nullable: true },
          school: { type: Type.STRING, nullable: true },
          period: { type: Type.STRING, nullable: true },
          details: { type: Type.STRING, nullable: true },
        },
      },
    },
    skills: { type: Type.ARRAY, items: { type: Type.STRING } },
    skillLevels: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          name: { type: Type.STRING },
          level: { type: Type.NUMBER },
        },
      },
    },
    qualities: { type: Type.ARRAY, items: { type: Type.STRING } },
    languages: { type: Type.ARRAY, items: { type: Type.STRING } },
    certifications: { type: Type.ARRAY, items: { type: Type.STRING } },
    projects: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, nullable: true },
          role: { type: Type.STRING, nullable: true },
          period: { type: Type.STRING, nullable: true },
          description: { type: Type.STRING, nullable: true },
        },
      },
    },
    interests: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
};

const cvImportExtractionSchema = {
  type: Type.OBJECT,
  properties: {
    readable: { type: Type.BOOLEAN },
    unreadableReason: { type: Type.STRING, nullable: true },
    cvData: cvDataSchema,
  },
  required: ['readable', 'cvData'],
};

const pdfLayoutExtractionSchema = {
  type: Type.OBJECT,
  properties: {
    cvData: cvDataSchema,
    layoutMeta: {
      type: Type.OBJECT,
      properties: {
        layoutStyle: { type: Type.STRING },
        accentHex: { type: Type.STRING },
        sidebarBgHex: { type: Type.STRING },
        sidebarTextLight: { type: Type.BOOLEAN },
        fontFamily: { type: Type.STRING },
        extraSections: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              items: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
        },
      },
    },
  },
};

function sanitizeOutputBaseName(fileName: string): string {
  const base = path.basename(fileName || 'cv-client').replace(/\.[^.]+$/, '');
  const safe = base.replace(/[^a-zA-Z0-9_\-\sÀ-ÿ]/g, '').trim();
  return safe || 'cv-client';
}

async function verifyAdminRequest(req: Request): Promise<boolean> {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return false;
  const adminApp = getFirebaseAdminApp();
  if (!adminApp) return false;
  try {
    const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
    const email = (decoded.email || '').trim().toLowerCase();
    return email === ADMIN_EMAIL && Boolean(decoded.email_verified);
  } catch {
    return false;
  }
}

function getServerPromoSecret(): string {
  const explicit = (process.env.PROMO_HMAC_SECRET || '').trim();
  if (explicit.length >= 16) return explicit;
  const cfg = getFirebaseRestConfig();
  const seedMaterial = [
    process.env.GEMINI_API_KEY || 'elite-cv-default-key',
    cfg?.projectId || 'elite-cv-project',
    cfg?.databaseId || 'elite-cv-db',
    ADMIN_EMAIL,
  ].join('::');
  return crypto.createHash('sha256').update(seedMaterial).digest('hex');
}

function normalizePromoCodeServer(raw: string): string {
  return String(raw || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function computePromoHmac(normalizedCode: string): string {
  return crypto
    .createHmac('sha256', getServerPromoSecret())
    .update(`promo:${normalizedCode}`)
    .digest('hex');
}

function computeClientHash(clientKey: string): string {
  return crypto
    .createHmac('sha256', getServerPromoSecret())
    .update(`client:${clientKey}`)
    .digest('hex');
}

function computeOrderSeal(params: {
  orderId: string;
  offerId: string;
  normalPriceAmount: number;
  appliedPriceAmount: number;
  promoCode: string;
}): string {
  return crypto
    .createHmac('sha256', getServerPromoSecret())
    .update(
      [
        params.orderId,
        params.offerId,
        String(params.normalPriceAmount),
        String(params.appliedPriceAmount),
        params.promoCode || '',
      ].join('|')
    )
    .digest('hex');
}

function formatServerPriceLabel(amount: number, currency: CurrencyCode): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  if (currency === 'FCFA') {
    const rounded = Math.round(safeAmount);
    return `${String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
  }
  const formatted = safeAmount.toLocaleString('fr-FR', {
    minimumFractionDigits: Number.isInteger(safeAmount) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return currency === 'EUR' ? `${formatted} €` : `${formatted} $`;
}

async function fetchAuthoritativeOffers(): Promise<OfferItem[]> {
  const cfg = getFirebaseRestConfig();
  if (!cfg) return DEFAULT_OFFERS;
  try {
    let deletedDefaultIds: string[] = [];
    try {
      const metaSnap = await firestoreGetDoc('settings/offersMeta');
      if (metaSnap.exists && metaSnap.data && Array.isArray(metaSnap.data.deletedDefaultIds)) {
        deletedDefaultIds = metaSnap.data.deletedDefaultIds
          .map((id) => String(id || '').trim())
          .filter(Boolean);
      }
    } catch {
      // Ignore meta read error
    }

    const listUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(cfg.databaseId)}/documents/offers?pageSize=100`;
    let docs: { name: string; fields?: Record<string, unknown> }[] = [];

    const resp = await fetch(listUrl);
    if (resp.ok) {
      const json = (await resp.json()) as {
        documents?: { name: string; fields?: Record<string, unknown> }[];
      };
      docs = Array.isArray(json.documents) ? json.documents : [];
    } else {
      const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        cfg.projectId
      )}/databases/${encodeURIComponent(cfg.databaseId)}/documents:runQuery`;
      const queryResp = await fetch(queryUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'offers' }],
            limit: 100,
          },
        }),
      });
      if (!queryResp.ok) {
        return mergeMissingDefaultOffers([], DEFAULT_OFFERS, deletedDefaultIds).map((o) =>
          sanitizeOfferRecord(o)
        );
      }
      const rows = (await queryResp.json()) as {
        document?: { name: string; fields?: Record<string, unknown> };
      }[];
      docs = rows
        .map((r) => r.document)
        .filter((d): d is { name: string; fields?: Record<string, unknown> } => Boolean(d?.name));
    }

    const list: OfferItem[] = docs
      .map((d) => {
        const id = d.name.split('/').pop() || '';
        const decoded: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(d.fields || {})) {
          decoded[k] = decodeFirestoreValue(v);
        }
        return sanitizeOfferRecord({
          id,
          title: String(decoded.title || ''),
          description: String(decoded.description || ''),
          priceLabel: String(decoded.priceLabel || ''),
          priceAmount: typeof decoded.priceAmount === 'number' ? decoded.priceAmount : 0,
          features: Array.isArray(decoded.features)
            ? decoded.features.map((f) => String(f || ''))
            : [],
          active: decoded.active !== false,
          archived: Boolean(decoded.archived),
          includeWord: decoded.includeWord !== false,
          includeCoverLetter: Boolean(decoded.includeCoverLetter),
          includeInterviewPrep:
            typeof decoded.includeInterviewPrep === 'boolean'
              ? decoded.includeInterviewPrep
              : undefined,
          includeAdaptations:
            typeof decoded.includeAdaptations === 'boolean'
              ? decoded.includeAdaptations
              : undefined,
          includeEnglishCv:
            typeof decoded.includeEnglishCv === 'boolean'
              ? decoded.includeEnglishCv
              : undefined,
          badgeLabel:
            typeof decoded.badgeLabel === 'string' && decoded.badgeLabel.trim()
              ? decoded.badgeLabel.trim()
              : undefined,
          offerKind: decoded.offerKind as OfferItem['offerKind'],
          sortOrder: typeof decoded.sortOrder === 'number' ? decoded.sortOrder : 0,
        });
      })
      .filter((o) => o.id && o.title);

    return mergeMissingDefaultOffers(list, DEFAULT_OFFERS, deletedDefaultIds).map((o) =>
      sanitizeOfferRecord(o)
    );
  } catch {
    return DEFAULT_OFFERS.map((o) => sanitizeOfferRecord(o));
  }
}

async function fetchPrimaryCurrency(): Promise<CurrencyCode> {
  try {
    const snap = await firestoreGetDoc('settings/commerce');
    const c = snap.exists && snap.data ? String(snap.data.primaryCurrency || '') : '';
    if (c === 'EUR' || c === 'USD' || c === 'FCFA') return c;
  } catch {
    // Fallback to FCFA
  }
  return 'FCFA';
}

interface ServerPromoEvaluation {
  valid: boolean;
  code: string;
  hmacHex: string;
  clientHash: string;
  statsExists: boolean;
  statsUpdateTime?: string;
  currentUsedCount: number;
  clientStatsExists: boolean;
  clientStatsUpdateTime?: string;
  currentClientUsesCount: number;
  offerId: string;
  offerTitle: string;
  normalPriceAmount: number;
  appliedPriceAmount: number;
  discountAmount: number;
  offerPrices: Record<
    string,
    {
      normalPriceAmount: number;
      appliedPriceAmount: number;
      discountAmount: number;
      applicable: boolean;
    }
  >;
  error?: string;
}

async function evaluatePromoServer(params: {
  rawCode: string;
  offerId?: string;
  clientKey: string;
  offers: OfferItem[];
}): Promise<ServerPromoEvaluation> {
  const trimmedDisplay = String(params.rawCode || '').trim();
  const code = normalizePromoCodeServer(trimmedDisplay);
  const hmacHex = code ? computePromoHmac(code) : '';
  const clientHash = computeClientHash(params.clientKey || 'anon');
  const requestedOffer =
    (params.offerId ? findOfferByIdOrAlias(params.offers, params.offerId) : undefined) ||
    params.offers.find((o) => o.active !== false && !o.archived) ||
    params.offers[0];

  const baseResult: ServerPromoEvaluation = {
    valid: false,
    code: trimmedDisplay,
    hmacHex,
    clientHash,
    statsExists: false,
    currentUsedCount: 0,
    clientStatsExists: false,
    currentClientUsesCount: 0,
    offerId: requestedOffer?.id || '',
    offerTitle: requestedOffer?.title || '',
    normalPriceAmount: Math.max(0, Number(requestedOffer?.priceAmount || 0)),
    appliedPriceAmount: Math.max(0, Number(requestedOffer?.priceAmount || 0)),
    discountAmount: 0,
    offerPrices: {},
  };

  if (trimmedDisplay.length < 1 || trimmedDisplay.length > 60 || !code) {
    return {
      ...baseResult,
      error: 'Le code promo doit contenir entre 1 et 60 caractères.',
    };
  }

  let lookupSnap: Awaited<ReturnType<typeof firestoreGetDoc>>;
  try {
    lookupSnap = await firestoreGetDoc(`promoLookups/${hmacHex}`);
  } catch {
    return { ...baseResult, error: 'Impossible de vérifier le code promo pour le moment.' };
  }

  if (!lookupSnap.exists || !lookupSnap.data) {
    return { ...baseResult, error: 'Ce code promo n’existe pas ou n’est pas valide.' };
  }

  const lookup = lookupSnap.data;
  const displayCode = String(lookup.code || trimmedDisplay).trim().slice(0, 60) || trimmedDisplay;
  baseResult.code = displayCode;
  if (lookup.active === false) {
    return { ...baseResult, error: 'Ce code promo a été désactivé.' };
  }

  const nowMs = Date.now();
  if (typeof lookup.startAt === 'string' && lookup.startAt.trim()) {
    const startMs = Date.parse(lookup.startAt);
    if (Number.isFinite(startMs) && nowMs < startMs) {
      return { ...baseResult, error: 'Ce code promo n’est pas encore actif.' };
    }
  }
  if (typeof lookup.endAt === 'string' && lookup.endAt.trim()) {
    const endMs = Date.parse(lookup.endAt);
    if (Number.isFinite(endMs) && nowMs > endMs) {
      return { ...baseResult, error: 'Ce code promo a expiré.' };
    }
  }

  // Load usage counters
  let statsExists = false;
  let statsUpdateTime: string | undefined;
  let currentUsedCount = 0;
  try {
    const statSnap = await firestoreGetDoc(`promoStats/${hmacHex}`);
    if (statSnap.exists && statSnap.data) {
      statsExists = true;
      statsUpdateTime = statSnap.updateTime;
      currentUsedCount =
        typeof statSnap.data.usedCount === 'number' ? Math.max(0, statSnap.data.usedCount) : 0;
    }
  } catch {
    // treat missing as 0
  }

  const maxTotal =
    typeof lookup.maxTotalUses === 'number' && lookup.maxTotalUses > 0 ? lookup.maxTotalUses : null;
  if (maxTotal !== null && currentUsedCount >= maxTotal) {
    return {
      ...baseResult,
      statsExists,
      statsUpdateTime,
      currentUsedCount,
      error: 'Ce code promo a atteint sa limite maximale d’utilisations.',
    };
  }

  let clientStatsExists = false;
  let clientStatsUpdateTime: string | undefined;
  let currentClientUsesCount = 0;
  try {
    const clientSnap = await firestoreGetDoc(`promoStats/${hmacHex}/clients/${clientHash}`);
    if (clientSnap.exists && clientSnap.data) {
      clientStatsExists = true;
      clientStatsUpdateTime = clientSnap.updateTime;
      currentClientUsesCount =
        typeof clientSnap.data.usesCount === 'number' ? Math.max(0, clientSnap.data.usesCount) : 0;
    }
  } catch {
    // treat missing as 0
  }

  const maxPerClient =
    typeof lookup.maxUsesPerClient === 'number' && lookup.maxUsesPerClient > 0
      ? lookup.maxUsesPerClient
      : null;
  if (maxPerClient !== null && currentClientUsesCount >= maxPerClient) {
    return {
      ...baseResult,
      statsExists,
      statsUpdateTime,
      currentUsedCount,
      clientStatsExists,
      clientStatsUpdateTime,
      currentClientUsesCount,
      error: 'Vous avez déjà atteint la limite d’utilisations de ce code promo.',
    };
  }

  const pricingMode = String(lookup.pricingMode || 'fixed_prices');
  const fixedOfferPrices =
    lookup.fixedOfferPrices && typeof lookup.fixedOfferPrices === 'object'
      ? (lookup.fixedOfferPrices as Record<string, unknown>)
      : {};
  const applicableOfferIds = Array.isArray(lookup.applicableOfferIds)
    ? lookup.applicableOfferIds.map((x) => String(x || '')).filter(Boolean)
    : [];
  const discountValue =
    typeof lookup.discountValue === 'number' && Number.isFinite(lookup.discountValue)
      ? Math.max(0, lookup.discountValue)
      : 0;

  const offerPrices: ServerPromoEvaluation['offerPrices'] = {};
  for (const o of params.offers) {
    if (o.archived) continue;
    const normal = Math.max(0, Math.round(Number(o.priceAmount || 0)));
    const equivIds = getEquivalentOfferIds(o.id);
    if (pricingMode === 'fixed_prices') {
      const matchedKey = equivIds.find(
        (eid) =>
          Object.prototype.hasOwnProperty.call(fixedOfferPrices, eid) &&
          typeof fixedOfferPrices[eid] === 'number' &&
          Number.isFinite(fixedOfferPrices[eid])
      );
      if (matchedKey) {
        const applied = Math.max(0, Math.round(Number(fixedOfferPrices[matchedKey])));
        offerPrices[o.id] = {
          normalPriceAmount: normal,
          appliedPriceAmount: applied,
          discountAmount: Math.max(0, normal - applied),
          applicable: true,
        };
      } else {
        offerPrices[o.id] = {
          normalPriceAmount: normal,
          appliedPriceAmount: normal,
          discountAmount: 0,
          applicable: false,
        };
      }
    } else if (pricingMode === 'percent_discount') {
      const eligible =
        applicableOfferIds.length === 0 || equivIds.some((eid) => applicableOfferIds.includes(eid));
      if (eligible) {
        const pct = Math.max(0, Math.min(100, discountValue));
        const disc = Math.round((normal * pct) / 100);
        const applied = Math.max(0, normal - disc);
        offerPrices[o.id] = {
          normalPriceAmount: normal,
          appliedPriceAmount: applied,
          discountAmount: Math.max(0, normal - applied),
          applicable: true,
        };
      } else {
        offerPrices[o.id] = {
          normalPriceAmount: normal,
          appliedPriceAmount: normal,
          discountAmount: 0,
          applicable: false,
        };
      }
    } else {
      const eligible =
        applicableOfferIds.length === 0 || equivIds.some((eid) => applicableOfferIds.includes(eid));
      if (eligible) {
        const applied = Math.max(0, Math.round(normal - discountValue));
        offerPrices[o.id] = {
          normalPriceAmount: normal,
          appliedPriceAmount: applied,
          discountAmount: Math.max(0, normal - applied),
          applicable: true,
        };
      } else {
        offerPrices[o.id] = {
          normalPriceAmount: normal,
          appliedPriceAmount: normal,
          discountAmount: 0,
          applicable: false,
        };
      }
    }
  }

  if (params.offerId) {
    const resolvedOfferId = requestedOffer?.id || params.offerId;
    const selectedQuote = offerPrices[resolvedOfferId] || offerPrices[params.offerId];
    if (!selectedQuote || !requestedOffer) {
      return {
        ...baseResult,
        statsExists,
        statsUpdateTime,
        currentUsedCount,
        clientStatsExists,
        clientStatsUpdateTime,
        currentClientUsesCount,
        offerPrices,
        error: 'Offre sélectionnée introuvable.',
      };
    }
    if (!selectedQuote.applicable) {
      return {
        ...baseResult,
        statsExists,
        statsUpdateTime,
        currentUsedCount,
        clientStatsExists,
        clientStatsUpdateTime,
        currentClientUsesCount,
        offerPrices,
        error: `Le code promo ${displayCode} ne s’applique pas à l’offre « ${requestedOffer.title} ».`,
      };
    }
    return {
      valid: true,
      code: displayCode,
      hmacHex,
      clientHash,
      statsExists,
      statsUpdateTime,
      currentUsedCount,
      clientStatsExists,
      clientStatsUpdateTime,
      currentClientUsesCount,
      offerId: requestedOffer.id,
      offerTitle: requestedOffer.title,
      normalPriceAmount: selectedQuote.normalPriceAmount,
      appliedPriceAmount: selectedQuote.appliedPriceAmount,
      discountAmount: selectedQuote.discountAmount,
      offerPrices,
    };
  }

  // No specific offer requested (e.g. URL ?promo=CODE): return valid=true if at least one offer is applicable
  const anyApplicable = Object.values(offerPrices).some((q) => q.applicable);
  if (!anyApplicable) {
    return {
      ...baseResult,
      offerPrices,
      error: 'Ce code promo n’est configuré pour aucune offre active.',
    };
  }

  const quoteForDefault =
    (requestedOffer && offerPrices[requestedOffer.id]) || {
      normalPriceAmount: 0,
      appliedPriceAmount: 0,
      discountAmount: 0,
    };

  return {
    valid: true,
    code: displayCode,
    hmacHex,
    clientHash,
    statsExists,
    statsUpdateTime,
    currentUsedCount,
    clientStatsExists,
    clientStatsUpdateTime,
    currentClientUsesCount,
    offerId: requestedOffer?.id || '',
    offerTitle: requestedOffer?.title || '',
    normalPriceAmount: quoteForDefault.normalPriceAmount,
    appliedPriceAmount: quoteForDefault.appliedPriceAmount,
    discountAmount: quoteForDefault.discountAmount,
    offerPrices,
  };
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function extractXmlParagraphs(xml: string): string {
  const paragraphs = xml.match(/<w:p\b[\s\S]*?<\/w:p>/g) || [];
  const lines: string[] = [];
  for (const p of paragraphs) {
    const runs = Array.from(p.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)).map((m) =>
      decodeXmlEntities(m[1] || '')
    );
    const line = runs.join('').trim();
    if (line) lines.push(line);
  }
  return lines.join('\n').trim();
}

async function extractDocxFullText(buffer: Buffer): Promise<string> {
  let mammothText = '';
  try {
    const result = await mammoth.extractRawText({ buffer });
    mammothText = (result.value || '').trim();
  } catch {
    mammothText = '';
  }

  try {
    const zip = await JSZip.loadAsync(buffer);
    const extraParts: string[] = [];
    const seen = new Set(
      mammothText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    );

    const xmlFiles = Object.keys(zip.files)
      .filter((name) => /^word\/(document|header\d*|footer\d*)\.xml$/i.test(name))
      .sort();

    for (const fileName of xmlFiles) {
      const xml = await zip.files[fileName].async('string');
      if (fileName.toLowerCase() === 'word/document.xml' && mammothText.length >= 40) {
        // Also extract Word TextBoxes (w:txbxContent) which mammoth ignores
        const textBoxes = xml.match(/<w:txbxContent\b[\s\S]*?<\/w:txbxContent>/g) || [];
        for (const box of textBoxes) {
          const boxText = extractXmlParagraphs(box);
          for (const line of boxText.split('\n')) {
            const clean = line.trim();
            if (clean && !seen.has(clean)) {
              seen.add(clean);
              extraParts.push(clean);
            }
          }
        }
      } else {
        const xmlText = extractXmlParagraphs(xml);
        for (const line of xmlText.split('\n')) {
          const clean = line.trim();
          if (clean && !seen.has(clean)) {
            seen.add(clean);
            extraParts.push(clean);
          }
        }
      }
    }

    const combined = [mammothText, ...extraParts].filter(Boolean).join('\n').trim();
    return combined;
  } catch {
    return mammothText;
  }
}

const PLACEHOLDER_TEXTS = new Set([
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

function cleanNullableString(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (PLACEHOLDER_TEXTS.has(trimmed.toLowerCase())) return '';
  return trimmed;
}

function cleanStringArray(arr: unknown): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => stripImportedBulletPrefix(cleanNullableString(item)))
    .filter(Boolean);
}

function sanitizeExtractedCvPayload(raw: Partial<CvData> | undefined): CvData {
  const src = raw || {};
  const skills = cleanStringArray(src.skills);
  const rawSkillLevels = Array.isArray(src.skillLevels)
    ? src.skillLevels
        .map((s) => ({
          name: cleanNullableString(s?.name),
          level: typeof s?.level === 'number' && Number.isFinite(s.level) ? Math.round(s.level) : 0,
        }))
        .filter((s) => s.name && s.level > 0 && s.level <= 100)
    : [];

  return deduplicateEducationAndCertifications(
    {
      fullName: cleanNullableString(src.fullName),
      headline: cleanNullableString(src.headline),
      email: cleanNullableString(src.email),
      phone: cleanNullableString(src.phone),
      location: cleanNullableString(src.location),
      website: cleanNullableString(src.website),
      summary: cleanNullableString(src.summary),
      experiences: Array.isArray(src.experiences)
        ? src.experiences
            .map((e) => ({
              role: cleanNullableString(e?.role),
              company: cleanNullableString(e?.company),
              period: cleanNullableString(e?.period),
              location: cleanNullableString(e?.location),
              highlights: cleanStringArray(e?.highlights),
            }))
            .filter((e) => e.role || e.company || e.period || e.location || e.highlights.length > 0)
        : [],
      education: Array.isArray(src.education)
        ? src.education
            .map((ed) => ({
              degree: cleanNullableString(ed?.degree),
              school: cleanNullableString(ed?.school),
              period: cleanNullableString(ed?.period),
              details: cleanNullableString(ed?.details),
            }))
            .filter((ed) => ed.degree || ed.school || ed.period || ed.details)
        : [],
      skills,
      ...(rawSkillLevels.length > 0 ? { skillLevels: rawSkillLevels } : {}),
      qualities: cleanStringArray(src.qualities),
      languages: cleanStringArray(src.languages),
      certifications: cleanStringArray(src.certifications),
      projects: Array.isArray(src.projects)
        ? src.projects
            .map((p) => ({
              title: cleanNullableString(p?.title),
              role: cleanNullableString(p?.role),
              period: cleanNullableString(p?.period),
              description: cleanNullableString(p?.description),
            }))
            .filter((p) => p.title || p.role || p.period || p.description)
        : [],
      interests: cleanStringArray(src.interests),
    },
    { classifyShortCourses: true }
  );
}

function hasAnyExtractedCvContent(cv: CvData): boolean {
  return Boolean(
    cv.fullName ||
      cv.headline ||
      cv.email ||
      cv.phone ||
      cv.location ||
      cv.website ||
      cv.summary ||
      cv.experiences.length > 0 ||
      cv.education.length > 0 ||
      cv.skills.length > 0 ||
      cv.languages.length > 0 ||
      cv.certifications.length > 0 ||
      (cv.qualities && cv.qualities.length > 0) ||
      (cv.projects && cv.projects.length > 0) ||
      (cv.interests && cv.interests.length > 0)
  );
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '35mb' }));
  app.use((err: unknown, _req: Request, res: Response, next: (err?: unknown) => void) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.too.large') {
      res.status(413).json({
        error: 'Fichier trop volumineux (maximum 25 Mo). Compressez le PDF ou collez le texte du CV.',
      });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/version', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({ version: APP_VERSION });
  });

  app.get('/api/config/public-url', (req: Request, res: Response) => {
    const envPublic = process.env.PUBLIC_APP_URL || process.env.APP_URL || '';
    const forwardedHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
    const inferred = forwardedHost ? `https://${forwardedHost}` : '';
    const publicUrl = toPublicHttpsUrl(envPublic) || toPublicHttpsUrl(inferred);
    res.json({ publicUrl });
  });

  app.post('/api/auth/verify-admin', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({
        ok: false,
        isAdmin: false,
        emailVerified: false,
        error: 'Jeton d’authentification manquant.',
      });
      return;
    }

    const adminApp = getFirebaseAdminApp();
    if (!adminApp) {
      res.status(500).json({
        ok: false,
        isAdmin: false,
        emailVerified: false,
        error: 'Configuration Firebase serveur indisponible.',
      });
      return;
    }

    try {
      const decoded = await getAdminAuth(adminApp).verifyIdToken(token);
      const email = (decoded.email || '').trim().toLowerCase();
      const emailVerified = Boolean(decoded.email_verified);
      const isAdmin = email === ADMIN_EMAIL && emailVerified;
      res.json({
        ok: true,
        uid: decoded.uid,
        email: decoded.email || '',
        emailVerified,
        isAdmin,
      });
    } catch {
      res.status(401).json({
        ok: false,
        isAdmin: false,
        emailVerified: false,
        error: 'Session invalide ou expirée. Veuillez vous reconnecter.',
      });
    }
  });

  app.post('/api/ai/parse-cv', async (req: Request, res: Response) => {
    try {
      const { fileName, mimeType, base64Data, rawText } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
        rawText?: string;
      };

      let extractedText = typeof rawText === 'string' ? rawText.trim() : '';

      const lowerName = (fileName || '').toLowerCase();
      const isLegacyDoc =
        (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx')) ||
        mimeType === 'application/msword';

      if (!extractedText && isLegacyDoc) {
        res.status(400).json({
          error:
            'L’ancien format Word (.doc) n’est pas lisible directement. Enregistrez votre document au format Word (.docx) ou PDF, ou collez son texte ci-dessous.',
        });
        return;
      }

      const isDocx =
        lowerName.endsWith('.docx') ||
        mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

      if (!extractedText && base64Data && isDocx) {
        const buffer = Buffer.from(base64Data, 'base64');
        extractedText = await extractDocxFullText(buffer);
        const meaningfulChars = extractedText.replace(/\s+/g, '').length;
        if (meaningfulChars < 20) {
          res.status(422).json({
            error:
              'Le texte de ce fichier Word est illisible ou vide (par exemple une image scannée collée dans Word ou un fichier protégé). Exportez-le en PDF ou image nette, ou collez le texte directement.',
          });
          return;
        }
      } else if (
        !extractedText &&
        base64Data &&
        (lowerName.endsWith('.txt') || mimeType === 'text/plain')
      ) {
        extractedText = Buffer.from(base64Data, 'base64').toString('utf8').trim();
        if (extractedText.replace(/\s+/g, '').length < 20) {
          res.status(422).json({
            error: 'Ce fichier texte est vide ou trop court pour contenir un CV lisible.',
          });
          return;
        }
      }

      const systemInstruction = [
        'Tu es un extracteur strict de CV (transcription littérale uniquement, zéro créativité).',
        'RÈGLE ABSOLUE : Recopie UNIQUEMENT ce qui est explicitement écrit dans le document fourni.',
        'INTERDICTIONS STRICTES :',
        '- N’invente JAMAIS aucune information, date, entreprise, école, diplôme, ville, poste, réalisation, chiffre, compétence, qualité, certification ou langue.',
        '- Ne reformule pas pour ajouter des faits ou des résultats qui ne figurent pas dans le document.',
        '- Transcription caractère par caractère : ne supprime ou n’altère JAMAIS la première lettre ni le premier mot d’une ligne ou d’une puce. Une lettre comme « I », « l », « o » ou « v » ne doit JAMAIS être considérée comme une puce : retire uniquement les vrais symboles de puce (•, -, –, —, *, ·, ▪, ➢, ✓) et les numéros du type « 1. » ou « 1) ». Exemple obligatoire : « Identifier, évaluer et prévenir les risques » doit rester exactement « Identifier, évaluer et prévenir les risques », JAMAIS « dentifier… ».',
        '- Nom complet (« fullName ») : recopie exactement le nom complet avec tous ses espaces d’origine entre prénom(s) et nom(s).',
        '- N’estime jamais rien : si une date, une entreprise, un lieu, un intitulé ou un niveau manque dans le document, laisse le champ null.',
        '- Ne génère JAMAIS un résumé (« summary ») à partir des expériences si aucune rubrique profil/résumé n’est écrite dans le CV : laisse summary = null.',
        '- N’utilise JAMAIS de valeurs bouche-trou (« Non précisé », « N/A », « Candidat », « À compléter », « Inconnu ») : retourne null.',
        '- Langues : recopie uniquement ce qui est écrit dans le document. Si aucun niveau n’est écrit (ex : « Français, Anglais »), retourne [« Français », « Anglais »] SANS ajouter de niveau (ni A1..C2, ni Courant). N’inclus un niveau que s’il figure explicitement dans le document.',
        '- Compétences : mets la liste exacte des compétences écrites dans « skills ». Laisse « skillLevels » vide ([]), SAUF si le document affiche explicitement un pourcentage ou une note chiffrée (ex : « Excel 85% »).',
        '- Éducation vs Certifications (ZÉRO DOUBLON) : les diplômes scolaires et universitaires (Certificat d’études primaires, CEP, CEPE, BEPC, Brevet, Baccalauréat, Bac, BTS, DUT, Licence, Master, MBA, Doctorat, diplôme d’ingénieur…) vont TOUJOURS dans « education », JAMAIS dans « certifications » (même si leur intitulé contient « Certificat »). Les certifications professionnelles, formations courtes, ateliers, séminaires, bootcamps, habilitations et attestations vont dans « certifications », une seule fois chacune avec la version la plus complète (titre, organisme, date) — ne garde jamais une version courte en plus d’une version détaillée. Un élément figurant dans « certifications » ne doit JAMAIS être répété dans « education ».',
        '- Nombres strictement tels quels : recopie exactement les nombres tels qu’ils sont écrits dans le document (garde « 5 ans » si le document écrit « 5 ans », et garde « 05 » si le document écrit « 05 », sans ajouter ni supprimer de zéro).',
        '- CV longs (plusieurs pages) : lis intégralement toutes les pages et extrais toutes les expériences, formations, compétences, langues, certifications et projets sans résumer ni omettre.',
        '- Texte illisible ou vide : si le document est flou, vide, corrompu, protégé ou ne contient pas de texte lisible d’un CV, mets readable = false, explique clairement la raison en français dans unreadableReason, et laisse cvData vide (null / []).',
        'Réponds uniquement en JSON strict selon le schéma.',
      ].join('\n');

      let rawParsed: ParsedCvAiPayload;
      if (extractedText) {
        if (extractedText.replace(/\s+/g, '').length < 20) {
          res.status(422).json({
            error: 'Le texte fourni est insuffisant ou illisible pour extraire un CV.',
          });
          return;
        }
        const ai = getAiClient();
        rawParsed = await runCvExtractionWithRetryAndFallback({
          ai,
          contents: `Voici le contenu texte intégral extrait du CV (${fileName || 'document'}):\n\n${extractedText.slice(0, 120000)}`,
          systemInstruction,
          schema: cvImportExtractionSchema,
          sourceLabel: fileName || 'text',
        });
      } else if (base64Data && (mimeType || lowerName.endsWith('.pdf'))) {
        const resolvedMime =
          mimeType ||
          (lowerName.endsWith('.pdf')
            ? 'application/pdf'
            : lowerName.endsWith('.png')
            ? 'image/png'
            : lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')
            ? 'image/jpeg'
            : lowerName.endsWith('.webp')
            ? 'image/webp'
            : '');
        const supportedBinary =
          resolvedMime === 'application/pdf' || resolvedMime.startsWith('image/');
        if (!supportedBinary) {
          res.status(400).json({
            error: 'Format de fichier non supporté. Utilisez PDF, Word (.docx), texte (.txt) ou image (JPG/PNG).',
          });
          return;
        }
        const binaryBuffer = Buffer.from(base64Data, 'base64');
        if (binaryBuffer.length < 32) {
          res.status(422).json({
            error: 'Le fichier importé est vide ou endommagé.',
          });
          return;
        }
        if (
          resolvedMime === 'application/pdf' &&
          !binaryBuffer.subarray(0, 64).toString('latin1').includes('%PDF')
        ) {
          res.status(422).json({
            error: 'Ce fichier PDF semble corrompu ou invalide. Vérifiez votre fichier ou collez le texte du CV.',
          });
          return;
        }
        const ai = getAiClient();
        rawParsed = await runCvExtractionWithRetryAndFallback({
          ai,
          contents: {
            parts: [
              { inlineData: { mimeType: resolvedMime, data: base64Data } },
              {
                text: `Lis intégralement toutes les pages de ce CV (${fileName || 'fichier'}) et extrais uniquement ce qui y est écrit, sans rien inventer. Si le texte est illisible, flou, vide ou inexploitable, indique readable=false.`,
              },
            ],
          },
          systemInstruction,
          schema: cvImportExtractionSchema,
          sourceLabel: fileName || resolvedMime,
        });
      } else {
        res.status(400).json({ error: 'Aucun fichier ou texte fourni.' });
        return;
      }

      const cleanedCv = sanitizeExtractedCvPayload(rawParsed.cvData);
      if (rawParsed.readable === false || !hasAnyExtractedCvContent(cleanedCv)) {
        const reason = cleanNullableString(rawParsed.unreadableReason);
        res.status(422).json({
          error:
            reason ||
            'Impossible de lire le texte de ce document (fichier scanné flou, image illisible, document protégé ou vide). Utilisez un PDF lisible, un fichier Word (.docx) ou collez votre texte directement.',
        });
        return;
      }

      res.json({ cvData: cleanedCv });
    } catch (error) {
      console.error('[parse-cv] Échec définitif de l’analyse du CV:', error);
      res.status(503).json({
        errorCode: 'AI_SERVICE_BUSY',
        error: CV_IMPORT_BUSY_MESSAGE,
      });
    }
  });

  // Admin-authenticated automatic CV conversion endpoint (PDF <-> Word .docx)
  app.post('/api/convert/cv', async (req: Request, res: Response) => {
    try {
      const isAdmin = await verifyAdminRequest(req);
      if (!isAdmin) {
        res.status(403).json({ error: 'Accès refusé : administrateur vérifié requis.' });
        return;
      }

      const { sourceFormat, targetFormat, fileName, mimeType, base64Data } = req.body as {
        sourceFormat?: string;
        targetFormat?: string;
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };

      const validSrc = sourceFormat === 'pdf' || sourceFormat === 'docx' || sourceFormat === 'doc';
      const validTarget = targetFormat === 'pdf' || targetFormat === 'docx';
      if (!validSrc || !validTarget || !base64Data || typeof base64Data !== 'string') {
        res.status(400).json({ error: 'Paramètres de conversion invalides.' });
        return;
      }

      if (base64Data.length > 14 * 1024 * 1024) {
        res.status(413).json({ error: 'Fichier trop volumineux pour la conversion (max 10 Mo).' });
        return;
      }

      const safeBase = sanitizeOutputBaseName(fileName || 'cv-client');
      const targetExt = targetFormat === 'pdf' ? 'pdf' : 'docx';
      const outputFileName = `${safeBase}.${targetExt}`;
      const outputMimeType =
        targetFormat === 'pdf'
          ? 'application/pdf'
          : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

      // Optional native Cloud conversion via ConvertAPI when configured
      const convertApiSecret = (process.env.CONVERTAPI_SECRET || '').trim();
      if (convertApiSecret) {
        try {
          const endpoint = `https://v2.convertapi.com/convert/${sourceFormat}/to/${targetExt}`;
          const apiRes = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${convertApiSecret}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              Parameters: [
                {
                  Name: 'File',
                  FileValue: {
                    Name: `${safeBase}.${sourceFormat}`,
                    Data: base64Data,
                  },
                },
                { Name: 'StoreFile', Value: false },
              ],
            }),
          });

          if (apiRes.ok) {
            const apiJson = (await apiRes.json()) as {
              Files?: { FileName?: string; FileData?: string }[];
            };
            const firstFile = apiJson.Files?.[0];
            if (firstFile?.FileData) {
              res.json({
                engine: 'convertapi',
                convertedBase64: firstFile.FileData,
                fileName: outputFileName,
                mimeType: outputMimeType,
              });
              return;
            }
          }
        } catch (convertErr) {
          console.warn('ConvertAPI fallback triggered:', convertErr);
        }
      }

      const ai = getAiClient();

      // PDF -> DOCX via Gemini visual layout + verbatim extraction + docx table builder
      if (sourceFormat === 'pdf' && targetFormat === 'docx') {
        const response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: mimeType === 'application/pdf' ? 'application/pdf' : 'application/pdf',
                  data: base64Data,
                },
              },
              {
                text:
                  "Analyse fidèlement ce CV PDF. Extrais TOUT le texte mot pour mot (résumé complet, toutes les expériences avec tous leurs points chiffrés, toutes les formations, compétences, qualités, langues, certifications, projets, intérêts, plus toute rubrique supplémentaire dans extraSections). Décris aussi la mise en page visuelle exacte dans layoutMeta : layoutStyle ('two-col-left', 'two-col-right', 'top-banner' ou 'single-col'), accentHex (couleur dominante #RRGGBB), sidebarBgHex (couleur de fond de la colonne latérale ou du bandeau #RRGGBB s'il y en a, sinon vide), sidebarTextLight (true si texte blanc/clair sur fond foncé/coloré), et fontFamily ('Calibri', 'Georgia' ou 'Arial').",
              },
            ],
          },
          config: {
            systemInstruction:
              'Tu es un expert en conversion fidèle PDF vers Word. Recopie exactement ce qui est écrit dans le document sans rien résumer ni inventer, en conservant strictement le premier caractère de chaque ligne/puce (une lettre comme « I » dans « Identifier, évaluer et prévenir les risques » n’est JAMAIS une puce ; seuls •, -, –, —, *, ·, ▪, ➢, ✓ et « 1. » / « 1) » sont des puces), les espaces du nom complet et les nombres exacts tels qu’écrits (garde « 5 ans » ou « 05 » sans ajouter ni retirer de zéro). Les diplômes scolaires (Certificat d’études primaires, BEPC, Baccalauréat, Licence…) vont toujours dans « education », jamais dans « certifications ». Chaque certification n’apparaît qu’une seule fois dans sa version la plus complète. Si une information est absente, retourne null.',
            responseMimeType: 'application/json',
            responseSchema: pdfLayoutExtractionSchema,
            seed: 0,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });

        const parsedPayload = JSON.parse((response.text || '{}').trim()) as {
          cvData?: Partial<CvData>;
          layoutMeta?: DocxLayoutMeta;
        };

        const normalizedCv = sanitizeExtractedCvPayload(parsedPayload.cvData);

        const docxDoc = buildLayoutPreservingDocxDocument(
          normalizedCv,
          parsedPayload.layoutMeta || {}
        );
        const docxBuffer = await Packer.toBuffer(docxDoc);

        res.json({
          engine: 'ai-layout',
          convertedBase64: docxBuffer.toString('base64'),
          fileName: outputFileName,
          mimeType: outputMimeType,
          cvData: normalizedCv,
          layoutMeta: parsedPayload.layoutMeta || {},
        });
        return;
      }

      // DOCX / DOC -> PDF: extract structured cvData (and tell client to render exact DOCX via docx-preview + jsPDF)
      let extractedText = '';
      if (sourceFormat === 'docx') {
        try {
          const buffer = Buffer.from(base64Data, 'base64');
          extractedText = await extractDocxFullText(buffer);
        } catch {
          extractedText = '';
        }
      }

      let cvData: Partial<CvData> | undefined;
      if (extractedText) {
        const aiRes = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `Voici le contenu texte intégral extrait du CV Word (${fileName || 'cv.docx'}):\n\n${extractedText.slice(0, 120000)}`,
          config: {
            systemInstruction:
              'Tu es un extracteur strict de CV. Recopie uniquement ce qui est écrit dans le document sans rien inventer ni ajouter, en conservant strictement le premier caractère de chaque ligne/puce (une lettre comme « I » dans « Identifier, évaluer et prévenir les risques » n’est JAMAIS une puce ; seuls •, -, –, —, *, ·, ▪, ➢, ✓ et « 1. » / « 1) » sont des puces), les espaces du nom complet et les nombres exacts tels qu’écrits (garde « 5 ans » ou « 05 » sans ajouter ni retirer de zéro). Les diplômes scolaires (Certificat d’études primaires, BEPC, Baccalauréat, Licence…) vont toujours dans « education », jamais dans « certifications ». Chaque certification n’apparaît qu’une seule fois dans sa version la plus complète. Si une information est absente, retourne null.',
            responseMimeType: 'application/json',
            responseSchema: cvDataSchema,
            seed: 0,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
        cvData = sanitizeExtractedCvPayload(
          JSON.parse((aiRes.text || '{}').trim()) as Partial<CvData>
        );
      }

      res.json({
        engine: 'client-docx-preview',
        needsClientPdfRender: true,
        fileName: outputFileName,
        mimeType: outputMimeType,
        cvData,
      });
    } catch (error) {
      console.error('Erreur /api/convert/cv:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors de la conversion du CV.',
      });
    }
  });

  app.post('/api/ai/extract-job-offer', async (req: Request, res: Response) => {
    try {
      const { fileName, mimeType, base64Data } = req.body as {
        fileName?: string;
        mimeType?: string;
        base64Data?: string;
      };

      if (!base64Data || typeof base64Data !== 'string') {
        res.status(400).json({ error: 'Aucun fichier d’offre d’emploi fourni.' });
        return;
      }

      const lowerName = (fileName || '').toLowerCase();
      const isLegacyDoc =
        (lowerName.endsWith('.doc') && !lowerName.endsWith('.docx')) ||
        mimeType === 'application/msword';

      if (isLegacyDoc) {
        res.status(400).json({
          error:
            'L’ancien format Word (.doc) n’est pas supporté directement. Enregistrez l’offre en .docx ou PDF, ou collez son texte.',
        });
        return;
      }

      const isDocx =
        lowerName.endsWith('.docx') ||
        mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

      if (isDocx) {
        const text = await extractDocxFullText(Buffer.from(base64Data, 'base64'));
        if (text.replace(/\s+/g, '').length < 15) {
          res.status(422).json({
            error: 'Ce fichier Word ne contient pas assez de texte lisible pour l’offre d’emploi.',
          });
          return;
        }
        res.json({ jobOfferText: text.slice(0, 20000) });
        return;
      }

      if (lowerName.endsWith('.txt') || mimeType === 'text/plain') {
        const text = Buffer.from(base64Data, 'base64').toString('utf8').trim();
        if (text.replace(/\s+/g, '').length < 15) {
          res.status(422).json({
            error: 'Ce fichier texte est vide ou trop court pour décrire une offre d’emploi.',
          });
          return;
        }
        res.json({ jobOfferText: text.slice(0, 20000) });
        return;
      }

      const resolvedMime =
        mimeType ||
        (lowerName.endsWith('.pdf')
          ? 'application/pdf'
          : lowerName.endsWith('.png')
          ? 'image/png'
          : lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')
          ? 'image/jpeg'
          : lowerName.endsWith('.webp')
          ? 'image/webp'
          : '');

      if (resolvedMime !== 'application/pdf' && !resolvedMime.startsWith('image/')) {
        res.status(400).json({
          error: 'Format non supporté. Importez un PDF, Word (.docx), texte (.txt) ou image (JPG/PNG).',
        });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: {
          parts: [
            { inlineData: { mimeType: resolvedMime, data: base64Data } },
            {
              text: `Extrais fidèlement tout le texte de cette offre d’emploi (${fileName || 'offre'}) sans rien inventer ni résumer abusivement. Si le document est flou ou illisible, mets readable=false.`,
            },
          ],
        },
        config: {
          systemInstruction:
            'Tu es un transcripteur strict d’offres d’emploi. Recopie fidèlement l’intitulé du poste, les missions, le profil recherché et les compétences demandées sans rien inventer.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              readable: { type: Type.BOOLEAN },
              unreadableReason: { type: Type.STRING, nullable: true },
              jobOfferText: { type: Type.STRING },
            },
            required: ['readable', 'jobOfferText'],
          },
          seed: 0,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim()) as {
        readable?: boolean;
        unreadableReason?: string | null;
        jobOfferText?: string;
      };
      const cleanText = (parsed.jobOfferText || '').trim();
      if (parsed.readable === false || cleanText.replace(/\s+/g, '').length < 15) {
        res.status(422).json({
          error:
            cleanNullableString(parsed.unreadableReason) ||
            'Impossible de lire le texte de cette offre d’emploi.',
        });
        return;
      }

      res.json({ jobOfferText: cleanText.slice(0, 20000) });
    } catch (error) {
      console.error('Erreur extract-job-offer:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors de la lecture de l’offre.',
      });
    }
  });

  app.post('/api/ai/adapt-cv', async (req: Request, res: Response) => {
    try {
      const { cvData, jobOffer, cvRef } = req.body as {
        cvData?: Partial<CvData>;
        jobOffer?: string;
        cvRef?: { kind?: string; id?: string };
      };

      if (!cvData || !jobOffer || jobOffer.trim().length < 15) {
        res.status(400).json({
          error: 'Veuillez fournir votre CV et le texte complet de l’offre d’emploi.',
        });
        return;
      }

      if (
        !cvRef ||
        (cvRef.kind !== 'privateLink' && cvRef.kind !== 'userCv') ||
        typeof cvRef.id !== 'string'
      ) {
        res.status(400).json({
          error: 'Référence du CV requise pour vérifier votre quota d’adaptations.',
        });
        return;
      }

      const targetKind = cvRef.kind;
      const targetId = cvRef.id.trim();
      const collectionName = targetKind === 'privateLink' ? 'privateLinks' : 'userCvs';

      if (targetKind === 'privateLink' && !/^[a-zA-Z0-9_-]{8,128}$/.test(targetId)) {
        res.status(400).json({ error: 'Jeton de lien privé invalide.' });
        return;
      }
      if (targetKind === 'userCv' && !/^[a-zA-Z0-9_-]{1,128}$/.test(targetId)) {
        res.status(400).json({ error: 'Identifiant de CV invalide.' });
        return;
      }

      let idToken = '';
      let callerUid = '';

      if (targetKind === 'userCv') {
        const authHeader = req.headers.authorization || '';
        idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (!idToken) {
          res.status(401).json({
            error: 'Connexion requise pour utiliser vos adaptations incluses.',
          });
          return;
        }
        const adminApp = getFirebaseAdminApp();
        if (!adminApp) {
          res.status(500).json({ error: 'Configuration Firebase serveur indisponible.' });
          return;
        }
        try {
          const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
          callerUid = decoded.uid;
        } catch {
          res.status(401).json({
            error: 'Session expirée ou invalide. Reconnectez-vous puis réessayez.',
          });
          return;
        }
      }

      // Fetch live adaptation settings + CV document quota state
      let defaultIncluded = 2;
      let defaultMaxRecharges = 3;
      let defaultRechargePrice = 500;
      try {
        const settingsSnap = await firestoreGetDoc('settings/adaptations');
        if (settingsSnap.exists && settingsSnap.data) {
          if (typeof settingsSnap.data.includedAdaptations === 'number') {
            defaultIncluded = settingsSnap.data.includedAdaptations;
          }
          if (typeof settingsSnap.data.maxRecharges === 'number') {
            defaultMaxRecharges = settingsSnap.data.maxRecharges;
          }
          if (typeof settingsSnap.data.rechargePriceAmount === 'number') {
            defaultRechargePrice = settingsSnap.data.rechargePriceAmount;
          }
        }
      } catch {
        // Use defaults if settings/adaptations hasn't been created yet
      }

      const loadAuthoritativeDoc = async () => {
        let snap: Awaited<ReturnType<typeof firestoreGetDoc>>;
        try {
          snap = await firestoreGetDoc(
            `${collectionName}/${encodeURIComponent(targetId)}`,
            targetKind === 'userCv' ? idToken : undefined
          );
        } catch (err) {
          const httpStatus =
            typeof err === 'object' && err !== null && 'httpStatus' in err
              ? Number((err as { httpStatus?: unknown }).httpStatus)
              : 0;
          if (targetKind === 'privateLink' && httpStatus === 403) {
            return {
              forbidden:
                'Ce lien n’est plus valide. Contactez votre conseiller sur WhatsApp.' as const,
            };
          }
          throw err;
        }
        if (!snap.exists || !snap.data) {
          return { notFound: true as const };
        }
        if (targetKind === 'userCv' && String(snap.data.userId || '') !== callerUid) {
          return { forbidden: 'Accès refusé à ce CV.' as const };
        }
        if (targetKind === 'privateLink') {
          const isRevoked = snap.data.revoked === true;
          const expiresRaw = snap.data.expiresAt;
          const expiresMs =
            typeof expiresRaw === 'string' && expiresRaw.trim() ? Date.parse(expiresRaw) : NaN;
          const isExpired = Number.isFinite(expiresMs) && expiresMs <= Date.now();
          if (isRevoked || isExpired) {
            return {
              forbidden:
                'Ce lien n’est plus valide. Contactez votre conseiller sur WhatsApp.' as const,
            };
          }
          if (snap.data.status !== 'unlocked') {
            return { forbidden: 'Débloquez d’abord ce CV avant d’adapter à une offre.' as const };
          }
        }
        const unlimited = snap.data.unlimitedAdaptations === true;
        const remaining =
          typeof snap.data.adaptationsRemaining === 'number'
            ? snap.data.adaptationsRemaining
            : defaultIncluded;
        const rechargesUsed =
          typeof snap.data.rechargesUsed === 'number' ? snap.data.rechargesUsed : 0;
        return {
          notFound: false as const,
          updateTime: snap.updateTime,
          unlimited,
          remaining,
          rechargesUsed,
        };
      };

      const initialDoc = await loadAuthoritativeDoc();
      if ('notFound' in initialDoc && initialDoc.notFound) {
        res.status(404).json({ error: 'CV introuvable.' });
        return;
      }
      if ('forbidden' in initialDoc && initialDoc.forbidden) {
        res.status(403).json({ error: initialDoc.forbidden });
        return;
      }

      if (!initialDoc.unlimited && initialDoc.remaining < 1) {
        res.status(403).json({
          error:
            initialDoc.rechargesUsed >= defaultMaxRecharges
              ? 'Limite de recharges atteinte pour ce CV. Contactez l’assistance.'
              : `Vos adaptations incluses sont utilisées. Rechargez pour ${defaultRechargePrice}.`,
          quotaExhausted: true,
          limitReached: initialDoc.rechargesUsed >= defaultMaxRecharges,
          adaptationsRemaining: 0,
          rechargesUsed: initialDoc.rechargesUsed,
        });
        return;
      }

      const inputHeadline = cleanNullableString(cvData.headline);
      const inputSummary = cleanNullableString(cvData.summary);
      const inputSkills = cleanStringArray(cvData.skills);
      const inputExperiences = Array.isArray(cvData.experiences)
        ? cvData.experiences.map((exp) => ({
            role: cleanNullableString(exp?.role),
            company: cleanNullableString(exp?.company),
            period: cleanNullableString(exp?.period),
            location: cleanNullableString(exp?.location),
            highlights: cleanStringArray(exp?.highlights),
          }))
        : [];

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `CV réel du candidat (JSON):\n${JSON.stringify(cvData)}\n\nOffre d'emploi ciblée:\n${jobOffer.slice(0, 12000)}`,
        config: {
          systemInstruction: [
            'Tu es un coach carrière senior expert ATS. Propose une adaptation ciblée du CV à l’offre d’emploi fournie, en proposant des modifications précises que le candidat validera une par une.',
            'RÈGLE ABSOLUE D’HONNÊTETÉ :',
            '- Travaille UNIQUEMENT à partir des informations réelles présentes dans le CV du candidat.',
            '- N’invente JAMAIS aucune expérience, entreprise, poste, date, diplôme, certification, réalisation chiffrée ou compétence absente du CV réel.',
            '- Pour « proposedHeadline » : propose une reformulation fidèle du poste visé si pertinent (sans inventer de titre mensonger), sinon null.',
            '- Pour « proposedSummary » : reformule le résumé existant pour mettre en avant les atouts réels en lien avec l’offre (s’il n’y a pas de résumé mais des expériences réelles, tu peux synthétiser uniquement ces expériences réelles).',
            '- Pour « proposedSkills » : réorganise d’abord les compétences existantes par ordre de pertinence pour l’offre, et n’ajoute un mot-clé de l’offre (« addedKeywords ») QUE s’il est clairement prouvé par les expériences, diplômes ou projets réels du candidat (ex : reformuler un terme équivalent utilisé dans ses missions).',
            '- Pour « proposedExperiences » : pour les expériences existantes (index 0..N-1) où c’est pertinent, propose une reformulation des réalisations (« afterHighlights ») mettant en valeur les mots-clés de l’offre à partir des faits réels de cette expérience. Garde exactement les mêmes faits.',
            '- Ne modifie jamais les nombres ni leur formatage (écris « 5 ans » et jamais « 05 ans ») et ne répète jamais une certification dans les formations.',
            '- Mets dans « missingKeywords » les exigences de l’offre absentes du parcours du candidat (pour l’informer sans jamais les rajouter de force dans le CV).',
            '- Rédige « coverLetter » dans la langue de l’offre (français par défaut), ancrée exclusivement dans le vrai parcours du candidat.',
            'Réponds uniquement en JSON strict.',
          ].join('\n'),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              proposedHeadline: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  after: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
              },
              proposedSummary: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  after: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
              },
              proposedSkills: {
                type: Type.OBJECT,
                nullable: true,
                properties: {
                  after: { type: Type.ARRAY, items: { type: Type.STRING } },
                  addedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                  reason: { type: Type.STRING },
                },
              },
              proposedExperiences: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    index: { type: Type.INTEGER },
                    afterHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                    reason: { type: Type.STRING },
                  },
                },
              },
              coverLetter: { type: Type.STRING },
              matchedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              missingKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              adaptationSummary: { type: Type.STRING },
            },
            required: [
              'proposedExperiences',
              'coverLetter',
              'matchedKeywords',
              'missingKeywords',
              'adaptationSummary',
            ],
          },
          seed: 0,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      const rawResult = JSON.parse((response.text || '{}').trim()) as {
        proposedHeadline?: { after?: string; reason?: string } | null;
        proposedSummary?: { after?: string; reason?: string } | null;
        proposedSkills?: {
          after?: string[];
          addedKeywords?: string[];
          reason?: string;
        } | null;
        proposedExperiences?: {
          index?: number;
          afterHighlights?: string[];
          reason?: string;
        }[];
        coverLetter?: string;
        matchedKeywords?: string[];
        missingKeywords?: string[];
        adaptationSummary?: string;
      };

      const nextHeadline = cleanNullableString(rawResult.proposedHeadline?.after);
      const proposedHeadline =
        nextHeadline && nextHeadline !== inputHeadline
          ? {
              before: inputHeadline,
              after: nextHeadline,
              reason:
                cleanNullableString(rawResult.proposedHeadline?.reason) ||
                'Intitulé aligné sur le vocabulaire de l’offre',
            }
          : null;

      const nextSummary = cleanNullableString(rawResult.proposedSummary?.after);
      const proposedSummary =
        nextSummary && nextSummary !== inputSummary
          ? {
              before: inputSummary,
              after: nextSummary,
              reason:
                cleanNullableString(rawResult.proposedSummary?.reason) ||
                'Résumé reformulé pour valoriser vos points forts face à l’offre',
            }
          : null;

      const nextSkills = cleanStringArray(rawResult.proposedSkills?.after);
      const skillsChanged =
        nextSkills.length > 0 && JSON.stringify(nextSkills) !== JSON.stringify(inputSkills);
      const proposedSkills = skillsChanged
        ? {
            before: inputSkills,
            after: nextSkills,
            addedKeywords: cleanStringArray(rawResult.proposedSkills?.addedKeywords),
            reason:
              cleanNullableString(rawResult.proposedSkills?.reason) ||
              'Compétences réordonnées selon les priorités de l’offre',
          }
        : null;

      const seenExpIdx = new Set<number>();
      const proposedExperiences = Array.isArray(rawResult.proposedExperiences)
        ? rawResult.proposedExperiences
            .map((item) => {
              const idx = typeof item?.index === 'number' ? item.index : -1;
              if (idx < 0 || idx >= inputExperiences.length || seenExpIdx.has(idx)) return null;
              seenExpIdx.add(idx);
              const orig = inputExperiences[idx];
              const afterHighlights = cleanStringArray(item?.afterHighlights);
              if (
                afterHighlights.length === 0 ||
                JSON.stringify(afterHighlights) === JSON.stringify(orig.highlights)
              ) {
                return null;
              }
              return {
                index: idx,
                role: orig.role,
                company: orig.company,
                beforeHighlights: orig.highlights,
                afterHighlights,
                reason:
                  cleanNullableString(item?.reason) ||
                  'Réalisations reformulées avec les mots-clés de l’offre',
              };
            })
            .filter(Boolean)
        : [];

      const proposal = {
        proposedHeadline,
        proposedSummary,
        proposedSkills,
        proposedExperiences,
        coverLetter: cleanNullableString(rawResult.coverLetter),
        matchedKeywords: cleanStringArray(rawResult.matchedKeywords),
        missingKeywords: cleanStringArray(rawResult.missingKeywords),
        adaptationSummary:
          cleanNullableString(rawResult.adaptationSummary) ||
          'Voici les ajustements proposés à partir de votre vrai parcours.',
      };

      // Atomically decrement remaining adaptations & record dated log entry in Firestore
      const cfg = getFirebaseRestConfig();
      if (!cfg) {
        res.status(500).json({ error: 'Configuration Firebase serveur indisponible.' });
        return;
      }

      const fullDocName = `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/${collectionName}/${targetId}`;
      let finalRemaining = initialDoc.remaining;

      const commitAttempt = async (
        snapshotInfo: {
          updateTime?: string;
          unlimited: boolean;
          remaining: number;
          rechargesUsed: number;
        }
      ) => {
        const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const logName = `${fullDocName}/adaptationLogs/${logId}`;
        const writes: unknown[] = [];

        if (!snapshotInfo.unlimited) {
          const nextRemaining = snapshotInfo.remaining - 1;
          writes.push({
            update: {
              name: fullDocName,
              fields: {
                adaptationsRemaining: encodeFirestoreValue(nextRemaining),
              },
            },
            updateMask: {
              fieldPaths: ['adaptationsRemaining'],
            },
            ...(snapshotInfo.updateTime
              ? { currentDocument: { updateTime: snapshotInfo.updateTime } }
              : {}),
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
          writes.push({
            update: {
              name: logName,
              fields: {
                action: encodeFirestoreValue('client_adapt'),
                delta: encodeFirestoreValue(-1),
                balanceAfter: encodeFirestoreValue(nextRemaining),
                note: encodeFirestoreValue('Adaptation du CV à une offre d’emploi'),
                ...(callerUid ? { userId: encodeFirestoreValue(callerUid) } : {}),
              },
            },
            currentDocument: { exists: false },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          });
          finalRemaining = nextRemaining;
        } else {
          writes.push({
            update: {
              name: logName,
              fields: {
                action: encodeFirestoreValue('client_adapt'),
                delta: encodeFirestoreValue(0),
                balanceAfter: encodeFirestoreValue(-1),
                note: encodeFirestoreValue('Adaptation du CV à une offre (déblocage exceptionnel)'),
                ...(callerUid ? { userId: encodeFirestoreValue(callerUid) } : {}),
              },
            },
            currentDocument: { exists: false },
            updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
          });
          finalRemaining = snapshotInfo.remaining;
        }

        return firestoreCommitWrites(writes, targetKind === 'userCv' ? idToken : undefined);
      };

      let commitRes = await commitAttempt(initialDoc);
      if (!commitRes.ok && (commitRes.status === 409 || commitRes.status === 412)) {
        const freshDoc = await loadAuthoritativeDoc();
        if (!('notFound' in freshDoc && freshDoc.notFound) && !('forbidden' in freshDoc && freshDoc.forbidden)) {
          if (!freshDoc.unlimited && freshDoc.remaining < 1) {
            res.status(403).json({
              error: `Vos adaptations incluses sont utilisées. Rechargez pour ${defaultRechargePrice}.`,
              quotaExhausted: true,
              adaptationsRemaining: 0,
              rechargesUsed: freshDoc.rechargesUsed,
            });
            return;
          }
          commitRes = await commitAttempt(freshDoc);
        }
      }

      if (!commitRes.ok) {
        console.error('Firestore quota commit failed:', commitRes.status, commitRes.errorText);
        res.status(commitRes.status === 403 ? 403 : 500).json({
          error:
            commitRes.status === 403
              ? 'Quota insuffisant ou accès refusé pour ce CV.'
              : 'Impossible de valider votre quota d’adaptation. Réessayez.',
        });
        return;
      }

      res.json({
        proposal,
        quota: {
          adaptationsRemaining: finalRemaining,
          rechargesUsed: initialDoc.rechargesUsed,
          unlimitedAdaptations: initialDoc.unlimited,
        },
      });
    } catch (error) {
      console.error('Erreur adapt-cv:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors de l’adaptation du CV.',
      });
    }
  });

  app.post('/api/ai/ats-score', async (req: Request, res: Response) => {
    try {
      const { cvData, jobOffer } = req.body as {
        cvData?: Record<string, unknown>;
        jobOffer?: string;
      };
      if (!cvData) {
        res.status(400).json({ error: 'Données du CV manquantes.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Évalue la compatibilité ATS et la qualité de ce CV:\n${JSON.stringify(cvData)}\n\n${
          jobOffer ? `Offre ciblée:\n${jobOffer.slice(0, 8000)}` : 'Évaluation générale ATS.'
        }`,
        config: {
          systemInstruction:
            "Tu es un système d'analyse ATS (Applicant Tracking System) et recruteur expert. Calcule un score réaliste sur 100, trois sous-scores (readabilityScore, keywordScore, impactScore sur 100), liste les points forts, les conseils d'amélioration concrets et une checklist de conformité ATS en français.",
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              overallScore: { type: Type.INTEGER },
              readabilityScore: { type: Type.INTEGER },
              keywordScore: { type: Type.INTEGER },
              impactScore: { type: Type.INTEGER },
              verdict: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
              checklist: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    label: { type: Type.STRING },
                    passed: { type: Type.BOOLEAN },
                  },
                },
              },
            },
          },
        },
      });

      const result = JSON.parse((response.text || '{}').trim());
      res.json(result);
    } catch (error) {
      console.error('Erreur ats-score:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors du calcul du score ATS.',
      });
    }
  });

  app.post('/api/ai/improve-text', async (req: Request, res: Response) => {
    try {
      const { section, fieldLabel, text, context, targetRole, cvFormat, cvLanguage } = req.body as {
        section?: string;
        fieldLabel?: string;
        text?: string;
        context?: string;
        targetRole?: string;
        cvFormat?: string;
        cvLanguage?: string;
      };
      if (!text || text.trim().length < 3) {
        res.status(400).json({ error: 'Saisissez d’abord un texte à améliorer.' });
        return;
      }

      const isEnglishTarget =
        cvLanguage === 'en' ||
        cvFormat === 'international_en' ||
        (cvFormat === 'canada' && cvLanguage !== 'fr');
      const isCanadaFr = cvFormat === 'canada' && cvLanguage === 'fr';
      const resolvedSection = section || fieldLabel || 'Contenu';
      const resolvedContext = context || targetRole || '';

      const systemInstruction = isEnglishTarget
        ? 'You are an expert North American and international English resume writer. Rewrite and polish the provided resume text so it is concise, ATS-friendly, impact-driven, and starts experience bullet points with strong action verbs while keeping every user-provided metric and number exactly as written (never add or remove leading zeros: keep "5 years" as "5 years" and "05" as "05"). NEVER invent experiences, metrics, diplomas, or companies. Preserve the exact input format (line-separated bullets or comma-separated list). Return JSON with improvedText.'
        : isCanadaFr
        ? "Tu es un rédacteur expert de CV professionnels pour le Canada francophone. Reformule et améliore le texte fourni pour qu'il soit clair, compatible ATS, orienté résultats et qu'il commence les points d'expérience par des verbes d'action précis, sans inventer de fausses données ni de chiffres. Garde tous les nombres strictement tels qu'écrits par le client (garde « 5 ans » tel quel et « 05 » tel quel, sans ajouter ni retirer de zéro). Garde exactement le même format (liste par sauts de ligne ou par virgules). Réponds uniquement en JSON."
        : "Tu es un rédacteur expert de CV professionnels francophones. Reformule et améliore le texte fourni pour qu'il soit clair, percutant, orienté résultats et compatible ATS, sans inventer de fausses données. Garde tous les nombres strictement tels qu'écrits par le client (garde « 5 ans » tel quel et « 05 » tel quel, sans ajouter ni retirer de zéro). Garde le même format (si c'est une liste séparée par des sauts de ligne ou des virgules, conserve la structure). Réponds uniquement avec le texte amélioré en JSON.";

      const ai = getAiClient();
      const result = await runAiJsonWithRetryAndFallback<{ improvedText?: string }>({
        ai,
        contents: `Rubrique du CV : ${resolvedSection}\nContexte du candidat : ${resolvedContext}\nTexte original :\n${text.slice(0, 4000)}`,
        systemInstruction,
        schema: {
          type: Type.OBJECT,
          properties: {
            improvedText: { type: Type.STRING },
          },
          required: ['improvedText'],
        },
        sourceLabel: resolvedSection,
        timeoutMs: 25000,
        logTag: '[improve-text]',
      });
      res.json({ improvedText: cleanNullableString(result.improvedText) || text });
    } catch (error) {
      console.error('Erreur improve-text:', error);
      res.status(503).json({
        error:
          "Le service d'amélioration IA est momentanément très sollicité. Réessayez dans un instant.",
      });
    }
  });

  app.post('/api/ai/translate-cv', async (req: Request, res: Response) => {
    try {
      const { cvData, targetFormat, targetZone } = req.body as {
        cvData?: Partial<CvData>;
        targetFormat?: 'canada' | 'international_en';
        targetZone?: 'usa' | 'uk_europe';
      };

      if (!cvData || typeof cvData !== 'object') {
        res.status(400).json({ error: 'Données du CV manquantes pour la traduction.' });
        return;
      }

      const resolvedFormat = targetFormat === 'international_en' ? 'international_en' : 'canada';
      const resolvedZone =
        resolvedFormat === 'international_en'
          ? targetZone === 'usa'
            ? 'usa'
            : 'uk_europe'
          : undefined;
      const resolvedPageFormat =
        resolvedFormat === 'canada' || resolvedZone === 'usa' ? 'letter' : 'a4';

      const sourcePayload = {
        fullName: cleanNullableString(cvData.fullName),
        headline: cleanNullableString(cvData.headline),
        email: cleanNullableString(cvData.email),
        phone: cleanNullableString(cvData.phone),
        location: cleanNullableString(cvData.location),
        website: cleanNullableString(cvData.website),
        summary: cleanNullableString(cvData.summary),
        experiences: Array.isArray(cvData.experiences) ? cvData.experiences : [],
        education: Array.isArray(cvData.education) ? cvData.education : [],
        skills: Array.isArray(cvData.skills) ? cvData.skills : [],
        qualities: Array.isArray(cvData.qualities) ? cvData.qualities : [],
        languages: Array.isArray(cvData.languages) ? cvData.languages : [],
        certifications: Array.isArray(cvData.certifications) ? cvData.certifications : [],
        projects: Array.isArray(cvData.projects) ? cvData.projects : [],
        interests: Array.isArray(cvData.interests) ? cvData.interests : [],
      };

      const ai = getAiClient();
      const rawTranslated = await runAiJsonWithRetryAndFallback<Partial<CvData>>({
        ai,
        contents: `Target style: ${
          resolvedFormat === 'canada'
            ? 'Canada (English, Letter, ATS-friendly)'
            : resolvedZone === 'usa'
            ? 'USA (English, Letter, ATS-friendly)'
            : 'UK / Europe (English, A4, ATS-friendly)'
        }\n\nSource CV JSON:\n${JSON.stringify(sourcePayload).slice(0, 22000)}`,
        systemInstruction: [
          'You are a senior bilingual (French -> English) executive resume translator specializing in Canadian, US, UK, and international ATS resumes.',
          'STRICT HONESTY & FIDELITY RULES (ZERO INVENTION, ZERO OMISSION):',
          '- Translate ONLY the information present in the source CV into natural, idiomatic professional English.',
          '- NEVER invent any experience, job title, company, diploma, certification, location, contact, language level, number, percentage, or metric that is not in the source CV.',
          '- NEVER omit any experience, education, project, skill, quality, certification, interest, language, email, or phone number.',
          '- PROPER NOUNS: Copy fullName, company names, school names, locations (city/country), and project titles EXACTLY as in the source CV, preserving spaces and capitalization verbatim.',
          '- CONTACT: Keep email, website, and ALL phone numbers verbatim as in the source CV.',
          '- UPPERCASE JOB TITLES: If headline or experience role is in ALL CAPS (e.g. "SUPERVISEUR HSE"), convert to normal Title Case (e.g. "HSE Supervisor"), while keeping acronyms (HSE, ISO, PDF, QHSE, IT, HR, ATS, PMP, ERP, SQL, B2B, etc.) in UPPERCASE.',
          '- DATES: Format dates as "Mon YYYY – Mon YYYY" (e.g., "Oct 2022 – Present") for Canada, USA, and UK / Europe. Remove day numbers (e.g., "15 octobre 2022" -> "Oct 2022"). NEVER change the month or year from the source CV. If a date is incomplete (e.g. "2021" or "Octobre"), keep it as-is without inventing a month or year.',
          '- LANGUAGES: Keep the exact same languages and preserve the exact proficiency levels chosen by the candidate (translated faithfully to their exact English CEFR equivalent, never upgrading, downgrading, or inventing a level).',
          "- NEVER alter, zero-pad, or strip zeros from metrics/numbers (keep \"5 years\" as \"5 years\", keep \"05\" as \"05\").",
          "- Keep school/university degrees (Certificat d'études primaires, BEPC, Baccalauréat, BTS, Licence, Master) in \"education\" and short trainings/certificates/attestations in \"certifications\", keeping only the most complete version of each certification and NEVER repeating any certification item inside \"education\".",
          "- For local francophone diplomas (e.g. BTS, Licence, Master, BAC), keep the original degree title and add a brief parenthetical English equivalent if clear (e.g., \"Licence en Gestion (Bachelor's degree equivalent)\").",
          '- Rewrite experience highlight bullets so each begins with a strong English action verb while keeping 100% of the candidate’s real facts and metrics.',
          '- If a source field or list is empty (e.g. location, website, projects), return empty string "" or empty array [] — NEVER write "N/A", "None", or "Location".',
          '- Return the EXACT same item count and order for experiences, education, projects, and languages.',
          'Return strict JSON matching the schema.',
        ].join('\n'),
        schema: {
          type: Type.OBJECT,
          properties: {
            fullName: { type: Type.STRING },
            headline: { type: Type.STRING },
            email: { type: Type.STRING },
            phone: { type: Type.STRING },
            location: { type: Type.STRING },
            website: { type: Type.STRING },
            summary: { type: Type.STRING },
            experiences: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  role: { type: Type.STRING },
                  company: { type: Type.STRING },
                  period: { type: Type.STRING },
                  location: { type: Type.STRING },
                  highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['role', 'company', 'period', 'location', 'highlights'],
              },
            },
            education: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  degree: { type: Type.STRING },
                  school: { type: Type.STRING },
                  period: { type: Type.STRING },
                  details: { type: Type.STRING },
                },
                required: ['degree', 'school', 'period', 'details'],
              },
            },
            skills: { type: Type.ARRAY, items: { type: Type.STRING } },
            qualities: { type: Type.ARRAY, items: { type: Type.STRING } },
            languages: { type: Type.ARRAY, items: { type: Type.STRING } },
            certifications: { type: Type.ARRAY, items: { type: Type.STRING } },
            projects: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  role: { type: Type.STRING },
                  period: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['title', 'role', 'period', 'description'],
              },
            },
            interests: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: [
            'fullName',
            'headline',
            'summary',
            'experiences',
            'education',
            'skills',
            'languages',
            'certifications',
          ],
        },
        sourceLabel: sourcePayload.headline || sourcePayload.fullName || 'translate-cv',
        timeoutMs: 35000,
        logTag: '[translate-cv]',
      });

      const translatedCv: CvData = postProcessTranslatedCv(
        {
          ...sourcePayload,
          fontFamily: cvData.fontFamily,
          fontSize: cvData.fontSize,
          cvFormat: cvData.cvFormat,
          cvLanguage: cvData.cvLanguage,
          internationalZone: cvData.internationalZone,
        },
        rawTranslated,
        {
          targetFormat: resolvedFormat,
          targetZone: resolvedZone,
        }
      );

      res.json({ translatedCv });
    } catch (error) {
      console.error('[translate-cv] Erreur définitive:', error);
      res.status(503).json({
        error:
          'Le service de traduction IA est momentanément très sollicité. Réessayez dans un instant.',
      });
    }
  });

  app.post('/api/ai/interview-prep', async (req: Request, res: Response) => {
    try {
      const { cvData, jobOffer } = req.body as {
        cvData?: Record<string, unknown>;
        jobOffer?: string;
      };
      if (!cvData) {
        res.status(400).json({ error: 'Données du CV manquantes pour préparer l’entretien.' });
        return;
      }

      const effectiveOfferText =
        typeof jobOffer === 'string' && jobOffer.trim().length > 0
          ? jobOffer.trim()
          : `Entretien général basé sur le profil du candidat (${String(
              cvData.headline || cvData.fullName || 'poste ciblé'
            )})`;

      const ai = getAiClient();
      const rawResult = await runAiJsonWithRetryAndFallback<{
        pitch60s?: string;
        questions?: {
          id?: string;
          category?: string;
          question?: string;
          whyAsked?: string;
          answerStructure?: string;
          isBehavioral?: boolean;
          sampleAnswer?: string;
          tip?: string;
        }[];
        questionsForRecruiter?: string[];
        practicalTips?: {
          preparation?: string[];
          punctuality?: string[];
          attire?: string[];
          attitude?: string[];
        };
      }>({
        ai,
        contents: `CV réel du candidat (JSON):\n${JSON.stringify(cvData).slice(0, 20000)}\n\nOffre d'emploi ciblée:\n${effectiveOfferText.slice(0, 12000)}`,
        systemInstruction: [
          'Tu es un coach carrière et recruteur senior francophone. Prépare une fiche complète de préparation à l’entretien d’embauche, entièrement en français.',
          'RÈGLES STRICTES D’HONNÊTETÉ :',
          '- Appuie-toi UNIQUEMENT sur les faits, postes, entreprises, formations, compétences, projets et chiffres présents dans le CV réel du candidat.',
          '- N’invente JAMAIS une expérience, un chiffre, un résultat chiffré, un diplôme, une certification ou une entreprise absente du CV.',
          '- Dans « sampleAnswer » (exemple de réponse), chaque fois qu’une information manque dans le CV pour illustrer un point (exemple concret, résultat chiffré, situation vécue, prétention salariale), écris littéralement « Complétez avec votre propre expérience » à cet endroit plutôt que d’inventer.',
          '- Ne promets jamais d’embauche ni ne garantis la réussite de l’entretien.',
          'CONTENU EXACT ATTENDU :',
          '1. « pitch60s » : une présentation orale fluide de 60 secondes (environ 130 à 160 mots) basée uniquement sur le vrai parcours du CV.',
          '2. « questions » : exactement 10 questions probables couvrant impérativement ce mélange : Présentation (« Parlez-moi de vous »), Motivation pour le poste/l’entreprise, Questions techniques liées à l’offre, Questions comportementales, Mises en situation, Points faibles ou transitions/trous du CV, et Prétentions salariales.',
          '   Pour CHAQUE question :',
          '   - id (« q_1 » à « q_10 »)',
          '   - category (ex: « Présentation », « Motivation », « Technique », « Comportementale », « Mise en situation », « Points faibles / Parcours », « Prétentions salariales »)',
          '   - question (claire et réaliste)',
          '   - whyAsked (pourquoi le recruteur pose cette question)',
          '   - answerStructure (structure recommandée d’une bonne réponse ; utilise explicitement la méthode STAR — Situation, Tâche, Action, Résultat — pour les questions comportementales et les mises en situation)',
          '   - isBehavioral (true pour comportementale ou mise en situation, sinon false)',
          '   - sampleAnswer (exemple rédigé uniquement avec le vrai CV + « Complétez avec votre propre expérience » dès qu’un détail manque)',
          '   - tip (conseil court et concret)',
          '3. « questionsForRecruiter » : exactement 5 questions pertinentes à poser au recruteur en fin d’entretien.',
          '4. « practicalTips » : 4 listes courtes (2 à 3 conseils chacune) pour : preparation, punctuality, attire (tenue), attitude.',
          'Réponds uniquement en JSON strict selon le schéma.',
        ].join('\n'),
        schema: {
          type: Type.OBJECT,
          properties: {
            pitch60s: { type: Type.STRING },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  category: { type: Type.STRING },
                  question: { type: Type.STRING },
                  whyAsked: { type: Type.STRING },
                  answerStructure: { type: Type.STRING },
                  isBehavioral: { type: Type.BOOLEAN },
                  sampleAnswer: { type: Type.STRING },
                  tip: { type: Type.STRING },
                },
                required: [
                  'id',
                  'category',
                  'question',
                  'whyAsked',
                  'answerStructure',
                  'isBehavioral',
                  'sampleAnswer',
                  'tip',
                ],
              },
            },
            questionsForRecruiter: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            practicalTips: {
              type: Type.OBJECT,
              properties: {
                preparation: { type: Type.ARRAY, items: { type: Type.STRING } },
                punctuality: { type: Type.ARRAY, items: { type: Type.STRING } },
                attire: { type: Type.ARRAY, items: { type: Type.STRING } },
                attitude: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['preparation', 'punctuality', 'attire', 'attitude'],
            },
          },
          required: ['pitch60s', 'questions', 'questionsForRecruiter', 'practicalTips'],
        },
        sourceLabel: String(cvData.headline || cvData.fullName || 'interview-prep'),
        timeoutMs: 40000,
        logTag: '[interview-prep]',
      });

      const normalizedQuestions = Array.isArray(rawResult.questions)
        ? rawResult.questions
            .slice(0, 12)
            .map((q, idx) => ({
              id: `q_${idx + 1}`,
              category: cleanNullableString(q?.category) || 'Entretien',
              question: cleanNullableString(q?.question),
              whyAsked:
                cleanNullableString(q?.whyAsked) ||
                'Vérifier la cohérence entre votre parcours et les exigences du poste.',
              answerStructure:
                cleanNullableString(q?.answerStructure) ||
                (q?.isBehavioral
                  ? 'Méthode STAR : Situation, Tâche, Action, Résultat.'
                  : 'Réponse structurée : idée principale, preuve tirée de votre parcours, lien avec le poste.'),
              isBehavioral: Boolean(q?.isBehavioral),
              sampleAnswer:
                cleanNullableString(q?.sampleAnswer) ||
                'Complétez avec votre propre expérience en vous appuyant sur votre parcours réel.',
              tip:
                cleanNullableString(q?.tip) ||
                'Restez concis, concret et fidèle à votre expérience réelle.',
            }))
            .filter((q) => q.question.length > 0)
        : [];

      if (normalizedQuestions.length === 0) {
        throw new Error('EMPTY_AI_RESPONSE (aucune question générée)');
      }

      const recruiterQuestions = cleanStringArray(rawResult.questionsForRecruiter).slice(0, 6);
      const tips = rawResult.practicalTips || {};
      const practicalTips = {
        preparation: cleanStringArray(tips.preparation).slice(0, 4),
        punctuality: cleanStringArray(tips.punctuality).slice(0, 4),
        attire: cleanStringArray(tips.attire).slice(0, 4),
        attitude: cleanStringArray(tips.attitude).slice(0, 4),
      };

      res.json({
        pitch60s: cleanNullableString(rawResult.pitch60s),
        questions: normalizedQuestions,
        questionsForRecruiter: recruiterQuestions,
        practicalTips,
      });
    } catch (error) {
      console.error('[interview-prep] Échec définitif de la préparation:', error);
      res.status(503).json({
        errorCode: 'INTERVIEW_AI_BUSY',
        error: INTERVIEW_PREP_BUSY_MESSAGE,
      });
    }
  });

  app.post('/api/ai/interview-feedback', async (req: Request, res: Response) => {
    try {
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      if (!idToken) {
        res.status(401).json({
          error: 'Connectez-vous à votre espace client pour évaluer votre réponse et suivre vos essais.',
        });
        return;
      }

      const adminApp = getFirebaseAdminApp();
      if (!adminApp) {
        res.status(503).json({
          errorCode: 'INTERVIEW_AI_BUSY',
          error: INTERVIEW_FEEDBACK_BUSY_MESSAGE,
        });
        return;
      }

      let callerUid = '';
      try {
        const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
        callerUid = decoded.uid;
      } catch {
        res.status(401).json({
          error: 'Votre session a expiré. Reconnectez-vous puis réessayez.',
        });
        return;
      }

      const { sessionId, questionId, cvData, jobOffer, question, userAnswer } = req.body as {
        sessionId?: string;
        questionId?: string;
        cvData?: Record<string, unknown>;
        jobOffer?: string;
        question?: string;
        userAnswer?: string;
      };

      const cleanSessionId = typeof sessionId === 'string' ? sessionId.trim() : '';
      const cleanQuestionId =
        typeof questionId === 'string' && questionId.trim()
          ? questionId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
          : 'q_1';
      const cleanQuestion = typeof question === 'string' ? question.trim() : '';
      const cleanUserAnswer = typeof userAnswer === 'string' ? userAnswer.trim() : '';

      if (!cleanSessionId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanSessionId)) {
        res.status(400).json({
          error: 'Enregistrez d’abord cette préparation dans « Mon espace » avant de lancer une évaluation.',
        });
        return;
      }

      if (!cleanQuestion || cleanUserAnswer.length < 5) {
        res.status(400).json({
          error: 'Saisissez ou dictez votre réponse (quelques mots minimum) avant de demander une évaluation.',
        });
        return;
      }

      // Read authoritative interview quota settings (default 5 included evaluations)
      let defaultIncluded = 5;
      try {
        const settingsSnap = await firestoreGetDoc('settings/interview');
        if (
          settingsSnap.exists &&
          settingsSnap.data &&
          typeof settingsSnap.data.includedEvaluations === 'number'
        ) {
          defaultIncluded = Math.max(0, Math.round(settingsSnap.data.includedEvaluations));
        }
      } catch {
        // Fallback to default 5 if settings/interview doesn't exist yet
      }

      const loadSessionDoc = async () => {
        const snap = await firestoreGetDoc(
          `users/${encodeURIComponent(callerUid)}/interviewSessions/${encodeURIComponent(cleanSessionId)}`,
          idToken
        );
        if (!snap.exists || !snap.data) {
          return { notFound: true as const };
        }
        if (String(snap.data.userId || '') !== callerUid) {
          return { forbidden: true as const };
        }
        const unlimited = snap.data.unlimitedEvaluations === true;
        const remaining =
          typeof snap.data.evaluationsRemaining === 'number'
            ? snap.data.evaluationsRemaining
            : defaultIncluded;
        const used =
          typeof snap.data.evaluationsUsed === 'number' ? snap.data.evaluationsUsed : 0;
        const existingEvaluations =
          snap.data.evaluations && typeof snap.data.evaluations === 'object'
            ? (snap.data.evaluations as Record<string, unknown>)
            : {};
        return {
          notFound: false as const,
          forbidden: false as const,
          updateTime: snap.updateTime,
          unlimited,
          remaining,
          used,
          existingEvaluations,
        };
      };

      const initialSession = await loadSessionDoc();
      if (initialSession.notFound) {
        res.status(404).json({ error: 'Session de préparation introuvable dans votre espace.' });
        return;
      }
      if (initialSession.forbidden) {
        res.status(403).json({ error: 'Accès refusé à cette session de préparation.' });
        return;
      }

      if (!initialSession.unlimited && initialSession.remaining < 1) {
        res.status(403).json({
          error: 'Vos évaluations incluses sont utilisées. Rechargez pour continuer.',
          quotaExhausted: true,
          evaluationsRemaining: 0,
        });
        return;
      }

      const ai = getAiClient();
      const rawEval = await runAiJsonWithRetryAndFallback<{
        score?: number;
        feedback?: string;
        strengths?: string[];
        improvements?: string[];
        improvedAnswer?: string;
        keyTip?: string;
      }>({
        ai,
        contents: `CV réel (contexte):\n${JSON.stringify(cvData || {}).slice(0, 8000)}\n\nOffre ciblée:\n${(jobOffer || '').slice(0, 5000)}\n\nQuestion d'entretien:\n${cleanQuestion}\n\nRéponse du candidat:\n${cleanUserAnswer.slice(0, 6000)}`,
        systemInstruction: [
          'Tu es un coach d’entretien francophone bienveillant, précis et rigoureux.',
          'Évalue la réponse rédigée ou dictée par le candidat et retourne en français :',
          '- « score » : note entière réaliste de 0 à 10.',
          '- « feedback » : explication courte et claire de la note (2 à 3 phrases).',
          '- « strengths » : 2 à 4 points forts précis présents dans sa réponse.',
          '- « improvements » : 2 à 4 points concrets à améliorer (clarté, structure STAR, précision).',
          '- « improvedAnswer » : une version améliorée, fluide et professionnelle de SA réponse.',
          '- « keyTip » : un conseil clé à retenir pour le jour J.',
          'RÈGLES ABSOLUES :',
          '- Construis « improvedAnswer » STRICTEMENT à partir de ce que le candidat a écrit dans sa réponse (et éventuellement des éléments déjà avérés dans son CV s’il y fait référence).',
          '- N’invente JAMAIS aucune nouvelle expérience, aucun chiffre, aucun résultat chiffré, aucun diplôme ni aucune entreprise que le candidat n’a pas mentionnés.',
          '- Ne promets jamais d’embauche ni de réussite garantie.',
          'Réponds uniquement en JSON strict.',
        ].join('\n'),
        schema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            feedback: { type: Type.STRING },
            strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
            improvements: { type: Type.ARRAY, items: { type: Type.STRING } },
            improvedAnswer: { type: Type.STRING },
            keyTip: { type: Type.STRING },
          },
          required: ['score', 'feedback', 'strengths', 'improvements', 'improvedAnswer', 'keyTip'],
        },
        sourceLabel: `eval-${cleanSessionId}-${cleanQuestionId}`,
        timeoutMs: 25000,
        logTag: '[interview-feedback]',
      });

      const normalizedScore =
        typeof rawEval.score === 'number' && Number.isFinite(rawEval.score)
          ? Math.max(0, Math.min(10, Math.round(rawEval.score)))
          : 6;
      const evaluationEntry = {
        questionId: cleanQuestionId,
        question: cleanQuestion.slice(0, 400),
        userAnswer: cleanUserAnswer.slice(0, 6000),
        score: normalizedScore,
        feedback:
          cleanNullableString(rawEval.feedback) ||
          'Réponse pertinente ; vous pouvez la structurer davantage autour d’un exemple concret.',
        strengths: cleanStringArray(rawEval.strengths).slice(0, 5),
        improvements: cleanStringArray(rawEval.improvements).slice(0, 5),
        improvedAnswer: cleanNullableString(rawEval.improvedAnswer) || cleanUserAnswer,
        keyTip:
          cleanNullableString(rawEval.keyTip) ||
          'Illustrez toujours votre propos par une situation réelle tirée de votre parcours.',
        evaluatedAt: new Date().toISOString(),
      };

      const cfg = getFirebaseRestConfig();
      if (!cfg) {
        res.status(503).json({
          errorCode: 'INTERVIEW_AI_BUSY',
          error: INTERVIEW_FEEDBACK_BUSY_MESSAGE,
        });
        return;
      }

      const docName = `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/users/${callerUid}/interviewSessions/${cleanSessionId}`;

      const commitEvaluation = async (snapshot: {
        updateTime?: string;
        unlimited: boolean;
        remaining: number;
        used: number;
        existingEvaluations: Record<string, unknown>;
      }) => {
        const mergedEvaluations = {
          ...snapshot.existingEvaluations,
          [cleanQuestionId]: evaluationEntry,
        };
        const nextUsed = snapshot.used + 1;
        const fields: Record<string, unknown> = {
          evaluations: encodeFirestoreValue(mergedEvaluations),
          evaluationsUsed: encodeFirestoreValue(nextUsed),
        };
        const fieldPaths = ['evaluations', 'evaluationsUsed'];
        let nextRemaining = snapshot.remaining;

        if (!snapshot.unlimited) {
          nextRemaining = Math.max(0, snapshot.remaining - 1);
          fields.evaluationsRemaining = encodeFirestoreValue(nextRemaining);
          fieldPaths.push('evaluationsRemaining');
        }

        const writes = [
          {
            update: {
              name: docName,
              fields,
            },
            updateMask: {
              fieldPaths,
            },
            ...(snapshot.updateTime
              ? { currentDocument: { updateTime: snapshot.updateTime } }
              : {}),
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          },
        ];

        const commitRes = await firestoreCommitWrites(writes, idToken);
        return { commitRes, nextRemaining, nextUsed, mergedEvaluations };
      };

      let committed = await commitEvaluation(initialSession);
      if (!committed.commitRes.ok && (committed.commitRes.status === 409 || committed.commitRes.status === 412)) {
        const fresh = await loadSessionDoc();
        if (!fresh.notFound && !fresh.forbidden) {
          if (!fresh.unlimited && fresh.remaining < 1) {
            res.status(403).json({
              error: 'Vos évaluations incluses sont utilisées. Rechargez pour continuer.',
              quotaExhausted: true,
              evaluationsRemaining: 0,
            });
            return;
          }
          committed = await commitEvaluation(fresh);
        }
      }

      if (!committed.commitRes.ok) {
        console.error(
          '[interview-feedback] Échec validation quota Firestore:',
          committed.commitRes.status,
          committed.commitRes.errorText
        );
        if (committed.commitRes.status === 403) {
          res.status(403).json({
            error: 'Vos évaluations incluses sont utilisées. Rechargez pour continuer.',
            quotaExhausted: true,
            evaluationsRemaining: 0,
          });
          return;
        }
        res.status(503).json({
          errorCode: 'INTERVIEW_AI_BUSY',
          error: INTERVIEW_FEEDBACK_BUSY_MESSAGE,
        });
        return;
      }

      res.json({
        ...evaluationEntry,
        evaluationsRemaining: committed.nextRemaining,
        evaluationsUsed: committed.nextUsed,
        unlimitedEvaluations: initialSession.unlimited,
        evaluations: committed.mergedEvaluations,
      });
    } catch (error) {
      console.error('[interview-feedback] Échec définitif de l’évaluation:', error);
      res.status(503).json({
        errorCode: 'INTERVIEW_AI_BUSY',
        error: INTERVIEW_FEEDBACK_BUSY_MESSAGE,
      });
    }
  });

  app.post('/api/admin/promo-hash', async (req: Request, res: Response) => {
    const isAdmin = await verifyAdminRequest(req);
    if (!isAdmin) {
      res.status(403).json({ error: 'Accès réservé à l’administrateur.' });
      return;
    }
    const { codes } = req.body as { codes?: string[] };
    const list = Array.isArray(codes) ? codes : [];
    const hashes: Record<string, string> = {};
    for (const raw of list.slice(0, 50)) {
      const trimmed = String(raw || '').trim();
      const normalized = normalizePromoCodeServer(trimmed);
      if (trimmed.length >= 1 && trimmed.length <= 60 && normalized.length >= 1) {
        const hex = computePromoHmac(normalized);
        hashes[trimmed] = hex;
        hashes[normalized] = hex;
      }
    }
    res.json({ hashes });
  });

  app.post('/api/admin/verify-orders', async (req: Request, res: Response) => {
    const isAdmin = await verifyAdminRequest(req);
    if (!isAdmin) {
      res.status(403).json({ error: 'Accès réservé à l’administrateur.' });
      return;
    }
    const { orders } = req.body as {
      orders?: {
        id: string;
        offerId: string;
        normalPriceAmount: number;
        appliedPriceAmount: number;
        promoCode?: string;
        serverSeal?: string;
      }[];
    };
    const verified: Record<string, boolean> = {};
    for (const ord of Array.isArray(orders) ? orders.slice(0, 200) : []) {
      if (!ord?.id || !ord.serverSeal) {
        if (ord?.id) verified[ord.id] = false;
        continue;
      }
      const expected = computeOrderSeal({
        orderId: ord.id,
        offerId: String(ord.offerId || ''),
        normalPriceAmount: Number(ord.normalPriceAmount || 0),
        appliedPriceAmount: Number(ord.appliedPriceAmount || 0),
        promoCode: String(ord.promoCode || ''),
      });
      verified[ord.id] = expected === ord.serverSeal;
    }
    res.json({ verified });
  });

  app.post('/api/promo/validate', async (req: Request, res: Response) => {
    try {
      const { code, offerId, guestKey } = req.body as {
        code?: string;
        offerId?: string;
        guestKey?: string;
      };
      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      let clientKey = `guest:${String(guestKey || req.ip || 'anon').slice(0, 64)}`;
      if (idToken) {
        const adminApp = getFirebaseAdminApp();
        if (adminApp) {
          try {
            const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
            clientKey = `uid:${decoded.uid}`;
          } catch {
            // fallback to guestKey
          }
        }
      }

      const offers = await fetchAuthoritativeOffers();
      const result = await evaluatePromoServer({
        rawCode: String(code || ''),
        offerId: typeof offerId === 'string' && offerId.trim() ? offerId.trim() : undefined,
        clientKey,
        offers,
      });

      res.json({
        valid: result.valid,
        code: result.code,
        offerId: result.offerId,
        offerTitle: result.offerTitle,
        normalPriceAmount: result.normalPriceAmount,
        appliedPriceAmount: result.appliedPriceAmount,
        discountAmount: result.discountAmount,
        offerPrices: result.offerPrices,
        ...(result.error ? { error: result.error } : {}),
      });
    } catch (error) {
      console.error('[promo-validate] Erreur:', error);
      res.status(500).json({ valid: false, error: 'Impossible de vérifier le code promo.' });
    }
  });

  app.post('/api/orders/checkout', async (req: Request, res: Response) => {
    try {
      const {
        offerId,
        promoCode,
        method,
        targetType,
        targetId,
        coverLetterId,
        clientName,
        clientContact,
        guestKey,
      } = req.body as {
        offerId?: string;
        promoCode?: string;
        method?: string;
        targetType?: 'userCv' | 'coverLetter' | 'privateLink' | 'other';
        targetId?: string;
        coverLetterId?: string;
        clientName?: string;
        clientContact?: string;
        guestKey?: string;
      };

      const cleanOfferId = typeof offerId === 'string' ? offerId.trim() : '';
      if (!cleanOfferId) {
        res.status(400).json({ error: 'Veuillez choisir une offre avant de valider.' });
        return;
      }

      const offers = await fetchAuthoritativeOffers();
      const offer = findOfferByIdOrAlias(offers, cleanOfferId);
      if (!offer || offer.active === false || offer.archived) {
        res.status(400).json({ error: 'Cette offre n’est plus disponible.' });
        return;
      }

      const authHeader = req.headers.authorization || '';
      const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      let callerUid = 'guest';
      let callerEmail = '';
      let authBearer: string | undefined;
      if (idToken) {
        const adminApp = getFirebaseAdminApp();
        if (adminApp) {
          try {
            const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
            callerUid = decoded.uid;
            callerEmail = decoded.email || '';
            authBearer = idToken;
          } catch {
            // fallback to guest if expired token? Better require valid or guest
          }
        }
      }

      const clientKey =
        callerUid !== 'guest'
          ? `uid:${callerUid}`
          : `guest:${String(guestKey || req.ip || 'anon').slice(0, 64)}`;

      const normalPriceAmount = Math.max(0, Math.round(Number(offer.priceAmount || 0)));
      let appliedPriceAmount = normalPriceAmount;
      let discountAmount = 0;
      let appliedPromoCode = '';
      let promoEval: ServerPromoEvaluation | null = null;

      if (typeof promoCode === 'string' && promoCode.trim()) {
        promoEval = await evaluatePromoServer({
          rawCode: promoCode,
          offerId: offer.id,
          clientKey,
          offers,
        });
        if (!promoEval.valid) {
          res.status(400).json({ error: promoEval.error || 'Code promo invalide.' });
          return;
        }
        appliedPromoCode = promoEval.code;
        appliedPriceAmount = promoEval.appliedPriceAmount;
        discountAmount = promoEval.discountAmount;
      }

      const primaryCurrency = await fetchPrimaryCurrency();
      const priceLabel = formatServerPriceLabel(appliedPriceAmount, primaryCurrency);
      const orderId = `ord_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      const serverSeal = computeOrderSeal({
        orderId,
        offerId: offer.id,
        normalPriceAmount,
        appliedPriceAmount,
        promoCode: appliedPromoCode,
      });

      const cfg = getFirebaseRestConfig();
      if (!cfg) {
        res.status(500).json({ error: 'Configuration Firebase serveur indisponible.' });
        return;
      }

      const cleanTargetType =
        targetType && ['userCv', 'coverLetter', 'privateLink', 'other'].includes(targetType)
          ? targetType
          : 'other';
      const cleanTargetId = String(targetId || 'sans-id').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'sans-id';
      const cleanCoverLetterId =
        typeof coverLetterId === 'string' && coverLetterId.trim()
          ? coverLetterId.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128)
          : '';
      const cleanMethod = String(method || 'Mobile Money / WhatsApp').trim().slice(0, 40) || 'WhatsApp';

      const orderDocName = `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/orders/${orderId}`;

      const attemptOrderCommit = async (currentPromoEval: ServerPromoEvaluation | null) => {
        const orderFields: Record<string, unknown> = {
          userId: encodeFirestoreValue(callerUid),
          clientName: encodeFirestoreValue(String(clientName || '').trim().slice(0, 140) || 'Client'),
          clientContact: encodeFirestoreValue(String(clientContact || '').trim().slice(0, 140)),
          userEmail: encodeFirestoreValue(callerEmail.slice(0, 180)),
          targetType: encodeFirestoreValue(cleanTargetType),
          cvId: encodeFirestoreValue(cleanTargetId),
          ...(cleanCoverLetterId ? { coverLetterId: encodeFirestoreValue(cleanCoverLetterId) } : {}),
          offerId: encodeFirestoreValue(offer.id),
          offerTitle: encodeFirestoreValue(offer.title.slice(0, 100)),
          normalPriceAmount: encodeFirestoreValue(normalPriceAmount),
          appliedPriceAmount: encodeFirestoreValue(appliedPriceAmount),
          discountAmount: encodeFirestoreValue(discountAmount),
          ...(appliedPromoCode ? { promoCode: encodeFirestoreValue(appliedPromoCode) } : {}),
          priceLabel: encodeFirestoreValue(priceLabel.slice(0, 40)),
          method: encodeFirestoreValue(cleanMethod),
          status: encodeFirestoreValue('pending'),
          serverSeal: encodeFirestoreValue(serverSeal),
        };

        const writes: unknown[] = [
          {
            update: {
              name: orderDocName,
              fields: orderFields,
            },
            currentDocument: { exists: false },
            updateTransforms: [
              { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
              { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
            ],
          },
        ];

        if (currentPromoEval && currentPromoEval.valid && currentPromoEval.hmacHex) {
          const statName = `projects/${cfg.projectId}/databases/${cfg.databaseId}/documents/promoStats/${currentPromoEval.hmacHex}`;
          writes.push({
            update: {
              name: statName,
              fields: {
                usedCount: encodeFirestoreValue(currentPromoEval.currentUsedCount + 1),
              },
            },
            currentDocument: currentPromoEval.statsExists && currentPromoEval.statsUpdateTime
              ? { updateTime: currentPromoEval.statsUpdateTime }
              : { exists: false },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });

          const clientStatName = `${statName}/clients/${currentPromoEval.clientHash}`;
          writes.push({
            update: {
              name: clientStatName,
              fields: {
                usesCount: encodeFirestoreValue(currentPromoEval.currentClientUsesCount + 1),
              },
            },
            currentDocument:
              currentPromoEval.clientStatsExists && currentPromoEval.clientStatsUpdateTime
                ? { updateTime: currentPromoEval.clientStatsUpdateTime }
                : { exists: false },
            updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
          });
        }

        return firestoreCommitWrites(writes, authBearer);
      };

      let commitRes = await attemptOrderCommit(promoEval);
      if (!commitRes.ok && promoEval && (commitRes.status === 409 || commitRes.status === 412)) {
        const freshEval = await evaluatePromoServer({
          rawCode: promoEval.code,
          offerId: offer.id,
          clientKey,
          offers,
        });
        if (!freshEval.valid) {
          res.status(400).json({ error: freshEval.error || 'Code promo épuisé ou expiré.' });
          return;
        }
        appliedPriceAmount = freshEval.appliedPriceAmount;
        discountAmount = freshEval.discountAmount;
        commitRes = await attemptOrderCommit(freshEval);
      }

      if (!commitRes.ok) {
        console.error('[orders-checkout] Firestore commit failed:', commitRes.status, commitRes.errorText);
        res.status(500).json({
          error: 'Impossible d’enregistrer la commande pour le moment. Réessayez.',
        });
        return;
      }

      res.json({
        ok: true,
        order: {
          id: orderId,
          userId: callerUid,
          clientName: String(clientName || '').trim() || 'Client',
          clientContact: String(clientContact || '').trim(),
          userEmail: callerEmail,
          targetType: cleanTargetType,
          cvId: cleanTargetId,
          ...(cleanCoverLetterId ? { coverLetterId: cleanCoverLetterId } : {}),
          offerId: offer.id,
          offerTitle: offer.title,
          normalPriceAmount,
          appliedPriceAmount,
          discountAmount,
          promoCode: appliedPromoCode || undefined,
          priceLabel,
          method: cleanMethod,
          status: 'pending',
        },
      });
    } catch (error) {
      console.error('[orders-checkout] Erreur:', error);
      res.status(500).json({ error: 'Erreur lors de la création de la commande.' });
    }
  });

  app.post('/api/ai/cover-letter', async (req: Request, res: Response) => {
    try {
      const {
        fullName,
        targetJobTitle,
        companyName,
        recipientName,
        recipientRole,
        jobOfferText,
        clientBackground,
        keyStrengths,
        cvData,
      } = req.body as {
        fullName?: string;
        targetJobTitle?: string;
        companyName?: string;
        recipientName?: string;
        recipientRole?: string;
        jobOfferText?: string;
        clientBackground?: string;
        keyStrengths?: string;
        cvData?: Record<string, unknown>;
      };

      const cleanJobTitle = String(targetJobTitle || '').trim();
      const cleanBackground = String(clientBackground || '').trim();
      const cleanStrengths = String(keyStrengths || '').trim();
      const hasCv = cvData && typeof cvData === 'object' && Object.keys(cvData).length > 0;

      if (!cleanJobTitle || (!cleanBackground && !cleanStrengths && !hasCv)) {
        res.status(400).json({
          error:
            'Indiquez le poste visé ainsi que votre parcours ou vos atouts (ou importez un CV) avant de générer la lettre.',
        });
        return;
      }

      const ai = getAiClient();
      const contextParts = [
        `Candidat : ${String(fullName || '').trim() || 'Non précisé'}`,
        `Poste visé : ${cleanJobTitle}`,
        `Entreprise : ${String(companyName || '').trim() || 'Non précisée'}`,
        recipientName ? `Destinataire : ${recipientName} (${recipientRole || ''})` : '',
        jobOfferText ? `Offre d’emploi :\n${String(jobOfferText).slice(0, 7000)}` : '',
        cleanBackground ? `Parcours fourni par le client :\n${cleanBackground.slice(0, 5000)}` : '',
        cleanStrengths ? `Atouts clés fournis :\n${cleanStrengths.slice(0, 3000)}` : '',
        hasCv ? `CV réel du client (JSON) :\n${JSON.stringify(cvData).slice(0, 12000)}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const result = await runAiJsonWithRetryAndFallback<{
        subjectLine?: string;
        salutation?: string;
        bodyParagraphs?: string[];
        closingFormula?: string;
      }>({
        ai,
        contents: contextParts,
        systemInstruction: [
          'Tu es un rédacteur expert de lettres de motivation professionnelles francophones.',
          'RÈGLES D’HONNÊTETÉ ABSOLUES (ZERO INVENTION) :',
          '- Rédige la lettre UNIQUEMENT à partir des informations explicitement fournies par le client (parcours, atouts, CV importé, offre d’emploi, entreprise).',
          '- N’invente JAMAIS aucune expérience, aucun diplôme, aucune certification, aucune entreprise précédente, aucun chiffre ni aucune compétence qui ne figurent pas dans les informations fournies.',
          '- Si un détail manque (ex: années d’expérience exactes ou nom d’entreprise), reste factuel sans inventer de chiffre.',
          'FORMAT STRICT ATTENDU EN JSON :',
          '- « subjectLine » : objet professionnel concis (ex : Candidature au poste de ...).',
          '- « salutation » : formule d’appel adaptée (ex : Madame, Monsieur, ou Madame [Nom],).',
          '- « bodyParagraphs » : exactement 3 ou 4 paragraphes structurés, fluides et convaincants (Accroche + compréhension du besoin / Parcours & réalisations réelles du candidat / Atouts & valeur ajoutée / Ouverture entretien), sans puces inutiles.',
          '- « closingFormula » : formule de politesse sobre et professionnelle.',
        ].join('\n'),
        schema: {
          type: Type.OBJECT,
          properties: {
            subjectLine: { type: Type.STRING },
            salutation: { type: Type.STRING },
            bodyParagraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
            closingFormula: { type: Type.STRING },
          },
          required: ['subjectLine', 'salutation', 'bodyParagraphs', 'closingFormula'],
        },
        sourceLabel: cleanJobTitle,
        timeoutMs: 30000,
        logTag: '[cover-letter]',
      });

      const paragraphs = cleanStringArray(result.bodyParagraphs);
      if (paragraphs.length === 0) {
        throw new Error('EMPTY_AI_RESPONSE (lettre vide)');
      }

      res.json({
        subjectLine:
          cleanNullableString(result.subjectLine) || `Objet : Candidature au poste de ${cleanJobTitle}`,
        salutation:
          cleanNullableString(result.salutation) ||
          (recipientName ? `Madame, Monsieur ${recipientName},` : 'Madame, Monsieur,'),
        bodyParagraphs: paragraphs,
        closingFormula:
          cleanNullableString(result.closingFormula) ||
          'Je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
      });
    } catch (error) {
      console.error('[cover-letter] Erreur de génération:', error);
      res.status(503).json({
        error:
          'Le service de rédaction est momentanément très sollicité. Réessayez dans un instant ou rédigez directement vos paragraphes ci-dessous.',
      });
    }
  });

  async function verifyAuthoritativeCvUnlock(
    req: Request,
    targetType: string | undefined,
    targetId: string | undefined,
    variant?: string
  ): Promise<{ authorized: boolean; statusCode: number; error?: string }> {
    const isAdmin = await verifyAdminRequest(req);
    if (isAdmin) {
      return { authorized: true, statusCode: 200 };
    }

    const cleanType = String(targetType || '').trim();
    const cleanId = String(targetId || '').trim();
    const requireEnglishUnlock = variant === 'english';
    if (!cleanId || (cleanType !== 'userCv' && cleanType !== 'privateLink')) {
      return {
        authorized: false,
        statusCode: 403,
        error: 'Déblocage requis avant de générer un document sans filigrane.',
      };
    }

    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    if (cleanType === 'userCv') {
      if (!idToken) {
        return {
          authorized: false,
          statusCode: 401,
          error: 'Connexion requise pour vérifier le déblocage de votre CV.',
        };
      }
      const adminApp = getFirebaseAdminApp();
      if (!adminApp) {
        return {
          authorized: false,
          statusCode: 500,
          error: 'Service de vérification indisponible.',
        };
      }
      let callerUid = '';
      try {
        const decoded = await getAdminAuth(adminApp).verifyIdToken(idToken);
        callerUid = decoded.uid;
      } catch {
        return {
          authorized: false,
          statusCode: 401,
          error: 'Session expirée. Veuillez vous reconnecter.',
        };
      }

      const docRes = await firestoreGetDoc(`userCvs/${encodeURIComponent(cleanId)}`, idToken);
      if (!docRes.exists || !docRes.data) {
        return {
          authorized: false,
          statusCode: 404,
          error: 'CV introuvable pour vérification de déblocage.',
        };
      }
      if (String(docRes.data.userId || '') !== callerUid) {
        return {
          authorized: false,
          statusCode: 403,
          error: 'Accès non autorisé à ce CV.',
        };
      }
      if (docRes.data.status !== 'unlocked') {
        return {
          authorized: false,
          statusCode: 403,
          error: 'Ce CV doit être débloqué avant le téléchargement sans filigrane.',
        };
      }
      if (requireEnglishUnlock && docRes.data.englishCvUnlocked !== true) {
        return {
          authorized: false,
          statusCode: 403,
          error: 'L’option CV en anglais doit être débloquée avant le téléchargement sans filigrane.',
        };
      }
      return { authorized: true, statusCode: 200 };
    }

    // privateLink verification
    const docRes = await firestoreGetDoc(
      `privateLinks/${encodeURIComponent(cleanId)}`,
      idToken || undefined
    );
    if (!docRes.exists || !docRes.data) {
      return {
        authorized: false,
        statusCode: 404,
        error: 'Lien privé introuvable.',
      };
    }
    if (docRes.data.revoked === true) {
      return {
        authorized: false,
        statusCode: 403,
        error: 'Ce lien privé a été révoqué.',
      };
    }
    if (docRes.data.expiresAt) {
      const expMs = Date.parse(String(docRes.data.expiresAt));
      if (Number.isFinite(expMs) && expMs <= Date.now()) {
        return {
          authorized: false,
          statusCode: 403,
          error: 'Ce lien privé a expiré.',
        };
      }
    }
    if (docRes.data.status !== 'unlocked') {
      return {
        authorized: false,
        statusCode: 403,
        error: 'Ce CV doit être débloqué avant le téléchargement sans filigrane.',
      };
    }
    if (requireEnglishUnlock && docRes.data.englishCvUnlocked !== true) {
      return {
        authorized: false,
        statusCode: 403,
        error: 'L’option CV en anglais doit être débloquée avant le téléchargement sans filigrane.',
      };
    }
    return { authorized: true, statusCode: 200 };
  }

  app.post('/api/cv/verify-export', async (req: Request, res: Response) => {
    try {
      const { targetType, targetId, variant } = req.body as {
        targetType?: string;
        targetId?: string;
        format?: string;
        variant?: string;
      };
      const check = await verifyAuthoritativeCvUnlock(req, targetType, targetId, variant);
      if (!check.authorized) {
        res.status(check.statusCode).json({
          authorized: false,
          error: check.error || 'Déblocage requis avant téléchargement sans filigrane.',
        });
        return;
      }
      res.json({ authorized: true, watermarkFree: true });
    } catch (error) {
      console.error('[verify-export] Erreur:', error);
      res.status(500).json({
        authorized: false,
        error: 'Impossible de vérifier le statut de déblocage côté serveur.',
      });
    }
  });

  app.post('/api/cv/export-word', async (req: Request, res: Response) => {
    try {
      const { targetType, targetId, variant, cvData, layoutMeta, fileName } = req.body as {
        targetType?: string;
        targetId?: string;
        variant?: string;
        cvData?: CvData;
        layoutMeta?: DocxLayoutMeta;
        fileName?: string;
      };
      const check = await verifyAuthoritativeCvUnlock(req, targetType, targetId, variant);
      if (!check.authorized) {
        res.status(check.statusCode).json({
          ok: false,
          error: check.error || 'Déblocage requis avant de générer le fichier Word.',
        });
        return;
      }
      if (!cvData || typeof cvData !== 'object') {
        res.status(400).json({ ok: false, error: 'Données du CV manquantes.' });
        return;
      }

      const docxDoc = buildLayoutPreservingDocxDocument(cvData, layoutMeta || {});
      const docxBuffer = await Packer.toBuffer(docxDoc);
      const baseName = sanitizeOutputBaseName(fileName || cvData.fullName || 'mon-cv-elite');
      const finalFileName = `${baseName}.docx`;

      res.json({
        ok: true,
        fileName: finalFileName,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        base64Data: docxBuffer.toString('base64'),
      });
    } catch (error) {
      console.error('[export-word] Erreur:', error);
      res.status(500).json({
        ok: false,
        error: 'Impossible de générer le document Word pour le moment.',
      });
    }
  });

  app.use((req: Request, res: Response, next) => {
    if (
      req.path === '/' ||
      req.path === '/index.html' ||
      req.path === '/sw.js' ||
      req.path === '/manifest.json'
    ) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const escapeAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const sendPatchedIndexHtml = (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      const indexFile = path.join(distPath, 'index.html');
      try {
        let html = fs.readFileSync(indexFile, 'utf8');
        const envPublic = process.env.PUBLIC_APP_URL || process.env.APP_URL || '';
        const forwardedHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
        const inferred = forwardedHost ? `https://${forwardedHost}` : '';
        const baseUrl = toPublicHttpsUrl(envPublic) || toPublicHttpsUrl(inferred);
        if (baseUrl) {
          const absOgImg = escapeAttr(`${baseUrl}/og-image.png?v=2`);
          const absUrl = escapeAttr(baseUrl);
          html = html
            .replace(/content="\/og-image\.png\?v=2"/g, `content="${absOgImg}"`)
            .replace(/"\/og-image\.png\?v=2"/g, `"${absOgImg}"`)
            .replace(
              '<meta property="og:site_name" content="Elite CV" />',
              `<meta property="og:site_name" content="Elite CV" />\n    <meta property="og:url" content="${absUrl}/" />`
            );
        }
        res.type('html').send(html);
      } catch {
        res.sendFile(indexFile);
      }
    };

    app.get(['/', '/index.html'], sendPatchedIndexHtml);
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            filePath.endsWith('.html') ||
            base === 'sw.js' ||
            base === 'manifest.json' ||
            base === 'apple-touch-icon.png' ||
            base.startsWith('favicon-')
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', sendPatchedIndexHtml);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Elite CV server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Elite CV server:', err);
  process.exit(1);
});
