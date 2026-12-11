import { Packer } from 'docx';
import { renderAsync } from 'docx-preview';
import { toJpeg, toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { buildLayoutPreservingDocxDocument, type DocxLayoutMeta } from './docxLayoutBuilder';
import { normalizeCvFontSize } from './cvDensity';
import { deduplicateEducationAndCertifications } from './cvContentRules';
import { CvData } from '../types/cv';

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const commaIdx = res.indexOf(',');
      resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Impossible de lire le fichier.'));
    reader.readAsDataURL(file);
  });
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadBase64File(base64Data: string, mimeType: string, fileName: string) {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  triggerBlobDownload(new Blob([bytes], { type: mimeType }), fileName);
}

export function base64ToFile(base64Data: string, mimeType: string, fileName: string): File {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mimeType });
}

export async function renderCvElementToPdfFile(
  element: HTMLElement,
  fileName: string,
  explicitPageFormat?: 'a4' | 'letter'
): Promise<File> {
  const pageNodes = Array.from(element.querySelectorAll<HTMLElement>('[data-cv-page="true"]'));
  const targets = pageNodes.length > 0 ? pageNodes : [element];

  const firstAttr = targets[0]?.getAttribute('data-page-format');
  const firstPageFmt: 'a4' | 'letter' =
    firstAttr === 'letter' || (!firstAttr && explicitPageFormat === 'letter') ? 'letter' : 'a4';

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: firstPageFmt,
    compress: true,
  });

  for (let i = 0; i < targets.length; i++) {
    const node = targets[i];
    const nodeAttr = node.getAttribute('data-page-format');
    const nodeFmt: 'a4' | 'letter' =
      nodeAttr === 'letter' || (!nodeAttr && firstPageFmt === 'letter') ? 'letter' : 'a4';
    const pxW = nodeFmt === 'letter' ? 816 : 794;
    const pxH = nodeFmt === 'letter' ? 1056 : 1123;

    const dataUrl = await toJpeg(node, {
      quality: 0.92,
      pixelRatio: 2,
      width: pxW,
      height: pxH,
      backgroundColor: '#ffffff',
      cacheBust: true,
      style: {
        transform: 'scale(1)',
        transformOrigin: 'top left',
        width: `${pxW}px`,
        height: `${pxH}px`,
      },
    });
    if (i > 0) {
      pdf.addPage(nodeFmt, 'portrait');
    }
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();
    pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'MEDIUM');
  }

  const blob = pdf.output('blob');
  const finalName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  return new File([blob], finalName, { type: 'application/pdf' });
}

export async function convertDocxFileToPdfFile(wordFile: File): Promise<File | null> {
  if (typeof document === 'undefined') return null;
  const lower = wordFile.name.toLowerCase();
  if (!lower.endsWith('.docx')) return null;

  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-12000px';
  container.style.top = '0';
  container.style.width = '794px';
  container.style.backgroundColor = '#ffffff';
  container.style.zIndex = '-1';
  container.style.pointerEvents = 'none';
  document.body.appendChild(container);

  try {
    const arrayBuffer = await wordFile.arrayBuffer();
    await renderAsync(arrayBuffer, container, undefined, {
      inWrapper: false,
      ignoreWidth: false,
      ignoreHeight: false,
      ignoreFonts: false,
      breakPages: true,
      experimental: false,
    });

    // Wait for layout & any embedded images inside DOCX to settle
    await new Promise((r) => setTimeout(r, 150));
    const imgs = Array.from(container.querySelectorAll('img'));
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((res) => {
              img.onload = () => res();
              img.onerror = () => res();
            })
      )
    );

    const sections = Array.from(container.querySelectorAll<HTMLElement>('section.docx'));
    const targets = sections.length > 0 ? sections : [container];

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = pdf.internal.pageSize.getHeight();

    let addedPages = 0;
    for (let i = 0; i < targets.length; i++) {
      const node = targets[i];
      if (!node || node.offsetHeight < 10) continue;

      const rect = node.getBoundingClientRect();
      const targetW = Math.max(Math.round(rect.width), 794);
      const targetH = Math.max(Math.round(rect.height), 200);

      const dataUrl = await toJpeg(node, {
        quality: 0.9,
        pixelRatio: 1.85,
        width: targetW,
        height: targetH,
        backgroundColor: '#ffffff',
      });

      if (addedPages > 0) pdf.addPage('a4', 'portrait');
      const renderedH = Math.min(pdfHeight, (targetH / targetW) * pdfWidth);
      pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfWidth, renderedH, undefined, 'MEDIUM');
      addedPages++;
    }

    if (addedPages === 0) return null;
    const blob = pdf.output('blob');
    const baseName = wordFile.name.replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.pdf`, { type: 'application/pdf' });
  } catch {
    return null;
  } finally {
    container.remove();
  }
}

export async function downloadCvAsPdf(
  element: HTMLElement,
  fileName: string,
  explicitPageFormat?: 'a4' | 'letter'
): Promise<void> {
  const pageNodes = Array.from(element.querySelectorAll<HTMLElement>('[data-cv-page="true"]'));
  const targets = pageNodes.length > 0 ? pageNodes : [element];

  const firstAttr = targets[0]?.getAttribute('data-page-format');
  const firstPageFmt: 'a4' | 'letter' =
    firstAttr === 'letter' || (!firstAttr && explicitPageFormat === 'letter') ? 'letter' : 'a4';

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: firstPageFmt,
  });

  for (let i = 0; i < targets.length; i++) {
    const node = targets[i];
    const nodeAttr = node.getAttribute('data-page-format');
    const nodeFmt: 'a4' | 'letter' =
      nodeAttr === 'letter' || (!nodeAttr && firstPageFmt === 'letter') ? 'letter' : 'a4';
    const pxW = nodeFmt === 'letter' ? 816 : 794;
    const pxH = nodeFmt === 'letter' ? 1056 : 1123;

    const dataUrl = await toPng(node, {
      quality: 1,
      pixelRatio: 2.5,
      width: pxW,
      height: pxH,
      backgroundColor: '#ffffff',
      cacheBust: true,
      style: {
        transform: 'scale(1)',
        transformOrigin: 'top left',
        width: `${pxW}px`,
        height: `${pxH}px`,
      },
    });
    if (i > 0) {
      pdf.addPage(nodeFmt, 'portrait');
    }
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    pdf.addImage(dataUrl, 'PNG', 0, 0, pageW, pageH, undefined, 'FAST');
  }

  pdf.save(fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`);
}

export async function buildWordFileFromCv(
  cv: CvData,
  accentHex: string,
  fileName: string,
  layoutMeta?: DocxLayoutMeta
): Promise<File> {
  const doc = buildLayoutPreservingDocxDocument(cv, {
    accentHex,
    ...layoutMeta,
  });
  const blob = await Packer.toBlob(doc);
  const finalName = fileName.toLowerCase().endsWith('.docx') ? fileName : `${fileName}.docx`;
  return new File([blob], finalName, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function downloadCvAsWord(
  cv: CvData,
  accentHex: string,
  fileName: string,
  layoutMeta?: DocxLayoutMeta
): Promise<void> {
  const file = await buildWordFileFromCv(cv, accentHex, fileName, layoutMeta);
  triggerBlobDownload(file, file.name);
}

export interface ServerCvExportTarget {
  targetType: 'userCv' | 'privateLink' | 'admin';
  targetId: string;
  idToken?: string;
  variant?: 'primary' | 'english';
}

export async function verifyServerCvExport(
  target: ServerCvExportTarget,
  format: 'pdf' | 'word'
): Promise<{ authorized: boolean; error?: string }> {
  const res = await fetch('/api/cv/verify-export', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(target.idToken ? { Authorization: `Bearer ${target.idToken}` } : {}),
    },
    body: JSON.stringify({
      targetType: target.targetType,
      targetId: target.targetId,
      format,
      ...(target.variant ? { variant: target.variant } : {}),
    }),
  });
  const json = (await res.json().catch(() => null)) as {
    authorized?: boolean;
    error?: string;
  } | null;
  if (!res.ok || !json?.authorized) {
    return {
      authorized: false,
      error: json?.error || 'Déblocage requis avant le téléchargement sans filigrane.',
    };
  }
  return { authorized: true };
}

export async function downloadServerProtectedWord(params: {
  target: ServerCvExportTarget;
  cv: CvData;
  accentHex: string;
  fileName: string;
  layoutMeta?: DocxLayoutMeta;
}): Promise<void> {
  const res = await fetch('/api/cv/export-word', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(params.target.idToken ? { Authorization: `Bearer ${params.target.idToken}` } : {}),
    },
    body: JSON.stringify({
      targetType: params.target.targetType,
      targetId: params.target.targetId,
      ...(params.target.variant ? { variant: params.target.variant } : {}),
      fileName: params.fileName,
      cvData: sanitizeCvForFirestore(params.cv),
      layoutMeta: {
        accentHex: params.accentHex,
        ...params.layoutMeta,
      },
    }),
  });

  const json = (await res.json().catch(() => null)) as {
    ok?: boolean;
    base64Data?: string;
    mimeType?: string;
    fileName?: string;
    error?: string;
  } | null;

  if (!res.ok || !json?.ok || !json?.base64Data) {
    throw new Error(
      json?.error || 'Déblocage requis avant de générer le fichier Word sans filigrane.'
    );
  }

  downloadBase64File(
    json.base64Data,
    json.mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    json.fileName || (params.fileName.endsWith('.docx') ? params.fileName : `${params.fileName}.docx`)
  );
}

export function sanitizeCvForFirestore(cv: CvData): CvData {
  const deduped = deduplicateEducationAndCertifications(cv);
  const cleaned: CvData = {
    fullName: deduped.fullName || '',
    headline: deduped.headline || '',
    email: deduped.email || '',
    phone: deduped.phone || '',
    location: deduped.location || '',
    website: deduped.website || '',
    summary: deduped.summary || '',
    experiences: Array.isArray(deduped.experiences)
      ? deduped.experiences.map((exp) => ({
          role: exp.role || '',
          company: exp.company || '',
          period: exp.period || '',
          location: exp.location || '',
          highlights: Array.isArray(exp.highlights) ? exp.highlights.filter((h) => typeof h === 'string') : [],
        }))
      : [],
    education: Array.isArray(deduped.education)
      ? deduped.education.map((edu) => ({
          degree: edu.degree || '',
          school: edu.school || '',
          period: edu.period || '',
          details: edu.details || '',
        }))
      : [],
    skills: Array.isArray(deduped.skills) ? deduped.skills.filter(Boolean) : [],
    languages: Array.isArray(deduped.languages) ? deduped.languages.filter(Boolean) : [],
    certifications: Array.isArray(deduped.certifications) ? deduped.certifications.filter(Boolean) : [],
  };

  if (deduped.photoDataUrl) {
    cleaned.photoDataUrl = deduped.photoDataUrl;
  }
  if (deduped.fontFamily) {
    cleaned.fontFamily = deduped.fontFamily;
  }
  cleaned.fontSize = normalizeCvFontSize(deduped.fontSize, deduped);
  if (deduped.cvFormat === 'canada' || deduped.cvFormat === 'international_en' || deduped.cvFormat === 'fr_afrique') {
    cleaned.cvFormat = deduped.cvFormat;
  }
  if (deduped.cvLanguage === 'fr' || deduped.cvLanguage === 'en') {
    cleaned.cvLanguage = deduped.cvLanguage;
  }
  if (deduped.englishTranslationValidated === true) {
    cleaned.englishTranslationValidated = true;
  }
  if (deduped.internationalZone === 'usa' || deduped.internationalZone === 'uk_europe') {
    cleaned.internationalZone = deduped.internationalZone;
  }
  if (deduped.pageFormat === 'a4' || deduped.pageFormat === 'letter') {
    cleaned.pageFormat = deduped.pageFormat;
  }
  if (Array.isArray(deduped.skillLevels) && deduped.skillLevels.length > 0) {
    cleaned.skillLevels = deduped.skillLevels.map((s) => ({
      name: s.name || '',
      level: Number(s.level) || 80,
    }));
  }
  if (Array.isArray(deduped.qualities) && deduped.qualities.length > 0) {
    cleaned.qualities = deduped.qualities.filter(Boolean);
  }
  if (Array.isArray(deduped.projects) && deduped.projects.length > 0) {
    cleaned.projects = deduped.projects.map((p) => ({
      title: p.title || '',
      role: p.role || '',
      period: p.period || '',
      description: p.description || '',
    }));
  }
  if (Array.isArray(deduped.interests) && deduped.interests.length > 0) {
    cleaned.interests = deduped.interests.filter(Boolean);
  }

  return cleaned;
}
