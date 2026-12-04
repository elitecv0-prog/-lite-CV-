import 'dotenv/config';
import express, { type Request, type Response } from 'express';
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
import type { CvData } from './src/types/cv.ts';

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

interface ParsedCvAiPayload {
  readable?: boolean;
  unreadableReason?: string | null;
  cvData?: Partial<CvData>;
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
  const { ai, contents, systemInstruction, schema, sourceLabel } = params;

  const callModelOnce = async (modelName: string): Promise<ParsedCvAiPayload> => {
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
            reject(new Error(`AI_TIMEOUT after ${CV_IMPORT_CALL_TIMEOUT_MS}ms (${modelName})`));
          }, CV_IMPORT_CALL_TIMEOUT_MS);
        }),
      ]);

      const rawText = (response.text || '').trim();
      if (!rawText) {
        throw new Error(`EMPTY_AI_RESPONSE (${modelName})`);
      }

      let parsed: ParsedCvAiPayload;
      try {
        parsed = JSON.parse(rawText) as ParsedCvAiPayload;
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
      console.error('[parse-cv] Échec appel IA (modèle principal):', {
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
  console.warn('[parse-cv] Bascule automatique vers le modèle de secours:', {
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
      console.error('[parse-cv] Échec appel IA (modèle de secours):', {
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

  throw lastError instanceof Error ? lastError : new Error('AI extraction failed after retries');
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
  return arr.map((item) => cleanNullableString(item)).filter(Boolean);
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

  return {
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
  };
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
        '- N’estime jamais rien : si une date, une entreprise, un lieu, un intitulé ou un niveau manque dans le document, laisse le champ null.',
        '- Ne génère JAMAIS un résumé (« summary ») à partir des expériences si aucune rubrique profil/résumé n’est écrite dans le CV : laisse summary = null.',
        '- N’utilise JAMAIS de valeurs bouche-trou (« Non précisé », « N/A », « Candidat », « À compléter », « Inconnu ») : retourne null.',
        '- Langues : recopie uniquement ce qui est écrit dans le document. Si aucun niveau n’est écrit (ex : « Français, Anglais »), retourne [« Français », « Anglais »] SANS ajouter de niveau (ni A1..C2, ni Courant). N’inclus un niveau que s’il figure explicitement dans le document.',
        '- Compétences : mets la liste exacte des compétences écrites dans « skills ». Laisse « skillLevels » vide ([]), SAUF si le document affiche explicitement un pourcentage ou une note chiffrée (ex : « Excel 85% »).',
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
              'Tu es un expert en conversion fidèle PDF vers Word. Recopie exactement ce qui est écrit dans le document sans rien résumer ni inventer. Si une information est absente, retourne null.',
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
              "Tu es un extracteur strict de CV. Recopie uniquement ce qui est écrit dans le document sans rien inventer ni ajouter. Si une information est absente, retourne null.",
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

      if (targetKind === 'privateLink' && !/^[a-zA-Z0-9_-]{12,128}$/.test(targetId)) {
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
      const { section, text, context } = req.body as {
        section?: string;
        text?: string;
        context?: string;
      };
      if (!text || text.trim().length < 3) {
        res.status(400).json({ error: 'Saisissez d’abord un texte à améliorer.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Rubrique du CV : ${section || 'Contenu'}\nContexte du candidat : ${context || ''}\nTexte original :\n${text.slice(0, 4000)}`,
        config: {
          systemInstruction:
            "Tu es un rédacteur expert de CV professionnels francophones. Reformule et améliore le texte fourni pour qu'il soit clair, percutant, orienté résultats et compatible ATS, sans inventer de fausses données. Garde le même format (si c'est une liste séparée par des sauts de ligne ou des virgules, conserve la structure). Réponds uniquement avec le texte amélioré en JSON.",
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              improvedText: { type: Type.STRING },
            },
          },
        },
      });

      const result = JSON.parse((response.text || '{}').trim());
      res.json(result);
    } catch (error) {
      console.error('Erreur improve-text:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors de l’amélioration du texte.',
      });
    }
  });

  app.post('/api/ai/interview-prep', async (req: Request, res: Response) => {
    try {
      const { cvData, jobOffer } = req.body as {
        cvData?: Record<string, unknown>;
        jobOffer?: string;
      };
      if (!cvData || !jobOffer || jobOffer.trim().length < 15) {
        res.status(400).json({ error: 'Veuillez coller une offre d’emploi pour préparer l’entretien.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `CV du candidat:\n${JSON.stringify(cvData)}\n\nOffre d'emploi:\n${jobOffer.slice(0, 10000)}`,
        config: {
          systemInstruction:
            "Tu es un recruteur senior. Génère 6 questions probables d'entretien basées sur l'offre d'emploi et le CV du candidat, un exemple de réponse solide ancré dans son vrai parcours, et un conseil tactique pour chaque question. Réponds en français au format JSON.",
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    category: { type: Type.STRING },
                    question: { type: Type.STRING },
                    sampleAnswer: { type: Type.STRING },
                    tip: { type: Type.STRING },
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
      console.error('Erreur interview-prep:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors de la préparation d’entretien.',
      });
    }
  });

  app.post('/api/ai/interview-feedback', async (req: Request, res: Response) => {
    try {
      const { cvData, jobOffer, question, userAnswer } = req.body as {
        cvData?: Record<string, unknown>;
        jobOffer?: string;
        question?: string;
        userAnswer?: string;
      };
      if (!question || !userAnswer || userAnswer.trim().length < 5) {
        res.status(400).json({ error: 'Veuillez saisir votre réponse avant de demander un retour.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `CV:\n${JSON.stringify(cvData || {})}\n\nOffre:\n${(jobOffer || '').slice(0, 5000)}\n\nQuestion posée: ${question}\nRéponse du candidat: ${userAnswer}`,
        config: {
          systemInstruction:
            "Évalue la réponse d'entraînement à l'entretien du candidat. Donne une note sur 10, un retour constructif précis, une version améliorée de sa réponse utilisant ses vraies expériences, et un conseil clé. Réponds en français en JSON.",
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              score: { type: Type.INTEGER },
              feedback: { type: Type.STRING },
              improvedAnswer: { type: Type.STRING },
              keyTip: { type: Type.STRING },
            },
          },
        },
      });

      const result = JSON.parse((response.text || '{}').trim());
      res.json(result);
    } catch (error) {
      console.error('Erreur interview-feedback:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors de l’évaluation de la réponse.',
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
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (filePath.endsWith('.html') || base === 'sw.js' || base === 'manifest.json') {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Elite CV server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Elite CV server:', err);
  process.exit(1);
});
