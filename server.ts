import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApp, getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import mammoth from 'mammoth';
import { Packer } from 'docx';
import { GoogleGenAI, Type } from '@google/genai';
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
      },
    },
    interests: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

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

      const ai = getAiClient();
      const systemInstruction =
        "Tu es un expert RH francophone. Extrais fidèlement toutes les informations d'un CV (nom, titre, contact, résumé, expériences avec réalisations, formations, compétences, langues, certifications). Ne rien inventer. Réponds en JSON strict selon le schéma.";

      let extractedText = typeof rawText === 'string' ? rawText.trim() : '';

      const lowerName = (fileName || '').toLowerCase();
      if (
        !extractedText &&
        base64Data &&
        (lowerName.endsWith('.docx') ||
          mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
      ) {
        const buffer = Buffer.from(base64Data, 'base64');
        const result = await mammoth.extractRawText({ buffer });
        extractedText = (result.value || '').trim();
      } else if (
        !extractedText &&
        base64Data &&
        (lowerName.endsWith('.txt') || mimeType === 'text/plain')
      ) {
        extractedText = Buffer.from(base64Data, 'base64').toString('utf8').trim();
      }

      let response;
      if (extractedText) {
        response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `Voici le contenu texte extrait du CV (${fileName || 'document'}):\n\n${extractedText.slice(0, 30000)}`,
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: cvDataSchema,
          },
        });
      } else if (base64Data && mimeType) {
        const supportedBinary =
          mimeType === 'application/pdf' ||
          mimeType.startsWith('image/');
        if (!supportedBinary) {
          res.status(400).json({
            error: 'Format de fichier non supporté. Utilisez PDF, Word (.docx), ou image (JPG/PNG).',
          });
          return;
        }
        response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: {
            parts: [
              { inlineData: { mimeType, data: base64Data } },
              { text: `Analyse ce CV (${fileName || 'fichier'}) et extrais toutes les données structurées.` },
            ],
          },
          config: {
            systemInstruction,
            responseMimeType: 'application/json',
            responseSchema: cvDataSchema,
          },
        });
      } else {
        res.status(400).json({ error: 'Aucun fichier ou texte fourni.' });
        return;
      }

      const parsed = JSON.parse((response.text || '{}').trim());
      res.json({ cvData: parsed });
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
              'Tu es un expert en conversion fidèle PDF vers Word. Ne résume rien, ne supprime aucune information, conserve exactement chaque intitulé, date, chiffre et réalisation.',
            responseMimeType: 'application/json',
            responseSchema: pdfLayoutExtractionSchema,
          },
        });

        const parsedPayload = JSON.parse((response.text || '{}').trim()) as {
          cvData?: Partial<CvData>;
          layoutMeta?: DocxLayoutMeta;
        };

        const rawCv = parsedPayload.cvData || {};
        const normalizedCv: CvData = {
          fullName: rawCv.fullName || safeBase,
          headline: rawCv.headline || '',
          email: rawCv.email || '',
          phone: rawCv.phone || '',
          location: rawCv.location || '',
          website: rawCv.website || '',
          summary: rawCv.summary || '',
          experiences: Array.isArray(rawCv.experiences) ? rawCv.experiences : [],
          education: Array.isArray(rawCv.education) ? rawCv.education : [],
          skills: Array.isArray(rawCv.skills) ? rawCv.skills : [],
          qualities: Array.isArray(rawCv.qualities) ? rawCv.qualities : [],
          languages: Array.isArray(rawCv.languages) ? rawCv.languages : [],
          certifications: Array.isArray(rawCv.certifications) ? rawCv.certifications : [],
          projects: Array.isArray(rawCv.projects) ? rawCv.projects : [],
          interests: Array.isArray(rawCv.interests) ? rawCv.interests : [],
        };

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
          const extracted = await mammoth.extractRawText({ buffer });
          extractedText = (extracted.value || '').trim();
        } catch {
          extractedText = '';
        }
      }

      let cvData: Partial<CvData> | undefined;
      if (extractedText) {
        const aiRes = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `Voici le contenu texte extrait du CV Word (${fileName || 'cv.docx'}):\n\n${extractedText.slice(0, 30000)}`,
          config: {
            systemInstruction:
              "Tu es un expert RH francophone. Extrais fidèlement toutes les informations d'un CV sans rien inventer.",
            responseMimeType: 'application/json',
            responseSchema: cvDataSchema,
          },
        });
        cvData = JSON.parse((aiRes.text || '{}').trim()) as Partial<CvData>;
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
