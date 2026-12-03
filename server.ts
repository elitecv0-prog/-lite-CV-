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
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'elitecv0@gmail.com').trim().toLowerCase();

function getFirebaseAdminApp(): FirebaseAdminApp | null {
  try {
    if (getApps().length > 0) {
      return getApp();
    }
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    const projectId = (raw.projectId || '').trim();
    if (!projectId || projectId === 'remixed-project-id') return null;
    return initializeApp({ projectId });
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

      let response;
      if (extractedText) {
        if (extractedText.replace(/\s+/g, '').length < 20) {
          res.status(422).json({
            error: 'Le texte fourni est insuffisant ou illisible pour extraire un CV.',
          });
          return;
        }
        const ai = getAiClient();
        response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `Voici le contenu texte intégral extrait du CV (${fileName || 'document'}):\n\n${extractedText.slice(0, 120000)}`,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: cvImportExtractionSchema,
            seed: 0,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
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
        response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: {
            parts: [
              { inlineData: { mimeType: resolvedMime, data: base64Data } },
              {
                text: `Lis intégralement toutes les pages de ce CV (${fileName || 'fichier'}) et extrais uniquement ce qui y est écrit, sans rien inventer. Si le texte est illisible, flou, vide ou inexploitable, indique readable=false.`,
              },
            ],
          },
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: cvImportExtractionSchema,
            seed: 0,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
      } else {
        res.status(400).json({ error: 'Aucun fichier ou texte fourni.' });
        return;
      }

      const rawParsed = JSON.parse((response.text || '{}').trim()) as {
        readable?: boolean;
        unreadableReason?: string | null;
        cvData?: Partial<CvData>;
      };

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
      console.error('Erreur parse-cv:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Erreur lors de l’analyse du CV.',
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

  app.post('/api/ai/adapt-cv', async (req: Request, res: Response) => {
    try {
      const { cvData, jobOffer } = req.body as {
        cvData?: Record<string, unknown>;
        jobOffer?: string;
      };
      if (!cvData || !jobOffer || jobOffer.trim().length < 15) {
        res.status(400).json({ error: 'Veuillez fournir votre CV et le texte de l’offre d’emploi.' });
        return;
      }

      const ai = getAiClient();
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `CV actuel du candidat (JSON):\n${JSON.stringify(cvData)}\n\nOffre d'emploi ciblée:\n${jobOffer.slice(0, 12000)}`,
        config: {
          systemInstruction:
            "Tu es un coach carrière senior. Adapte le CV à l'offre d'emploi sans jamais inventer de faux diplômes ou fausses expériences : reformule le titre, le résumé professionnel, réordonne les compétences par pertinence, mets en valeur les mots-clés de l'offre dans les réalisations existantes, puis rédige une lettre de motivation percutante et structurée dans la langue de l'offre (français par défaut). Réponds en JSON strict.",
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              adaptedCv: cvDataSchema,
              coverLetter: { type: Type.STRING },
              matchedKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              missingKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
              adaptationSummary: { type: Type.STRING },
            },
          },
        },
      });

      const result = JSON.parse((response.text || '{}').trim());
      res.json(result);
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
