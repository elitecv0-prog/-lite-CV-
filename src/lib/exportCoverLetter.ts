import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { triggerBlobDownload } from './exportCv';
import type { CoverLetterFormData, CoverLetterLayout, CvFontFamily } from '../types/cv';

export function buildEmptyCoverLetterForm(): CoverLetterFormData {
  const todayStr = new Date().toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return {
    fullName: '',
    email: '',
    phone: '',
    location: '',
    targetJobTitle: '',
    companyName: '',
    recipientName: '',
    recipientRole: '',
    jobOfferText: '',
    clientBackground: '',
    keyStrengths: '',
    importedCvSummary: '',
    letterDate: todayStr,
    subjectLine: 'Objet : Candidature',
    salutation: 'Madame, Monsieur,',
    bodyParagraphs: [
      "Actuellement à la recherche d'une nouvelle opportunité professionnelle, je vous soumets ma candidature au poste visé au sein de votre structure.",
      "Mon parcours et mes expériences réelles m'ont permis de développer des compétences solides, une grande rigueur et un sens affirmé des responsabilités.",
      "Motivé(e) à l'idée de contribuer concrètement à vos objectifs, je serais ravi(e) de vous présenter mon parcours lors d'un entretien.",
    ],
    closingFormula:
      "Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
  };
}

export function parsePlainCoverLetterText(
  rawText: string,
  defaults?: Partial<CoverLetterFormData>
): CoverLetterFormData {
  const base = { ...buildEmptyCoverLetterForm(), ...defaults };
  const clean = String(rawText || '').trim();
  if (!clean) return base;

  const blocks = clean
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  if (blocks.length === 0) return base;

  let subjectLine = base.subjectLine;
  let salutation = base.salutation;
  let closingFormula = base.closingFormula;
  const body: string[] = [];

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const lower = b.toLowerCase();
    if (i === 0 && (lower.startsWith('objet') || lower.startsWith('candidature'))) {
      subjectLine = b.startsWith('Objet') || b.startsWith('objet') ? b : `Objet : ${b}`;
    } else if (
      i <= 2 &&
      (lower.startsWith('madame') || lower.startsWith('monsieur') || lower.startsWith('bonjour')) &&
      b.length < 120
    ) {
      salutation = b;
    } else if (
      i >= blocks.length - 2 &&
      (lower.includes('salutations') ||
        lower.includes('agréer') ||
        lower.includes('cordialement') ||
        lower.includes('respectueuses'))
    ) {
      closingFormula = b;
    } else if (
      i === blocks.length - 1 &&
      defaults?.fullName &&
      b.toLowerCase() === defaults.fullName.toLowerCase()
    ) {
      // signature name already rendered separately
    } else {
      body.push(b);
    }
  }

  return {
    ...base,
    subjectLine,
    salutation,
    bodyParagraphs: body.length > 0 ? body : base.bodyParagraphs,
    closingFormula,
  };
}

export function stringifyCoverLetterFormData(form: CoverLetterFormData): string {
  return [
    form.subjectLine,
    form.salutation,
    ...(form.bodyParagraphs || []).filter((p) => p.trim()),
    form.closingFormula,
    form.fullName,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function downloadCoverLetterAsPdf(
  element: HTMLElement,
  fileName: string
): Promise<void> {
  const pageNode =
    element.querySelector<HTMLElement>('[data-letter-page="true"]') || element;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();

  const dataUrl = await toPng(pageNode, {
    quality: 1,
    pixelRatio: 2.5,
    width: 794,
    height: 1123,
    backgroundColor: '#ffffff',
    cacheBust: true,
    style: {
      transform: 'scale(1)',
      transformOrigin: 'top left',
      width: '794px',
      height: '1123px',
    },
  });

  pdf.addImage(dataUrl, 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
  const safeName = fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  pdf.save(safeName);
}

function resolveDocxFont(fontFamily: CvFontFamily): string {
  if (fontFamily === 'serif') return 'Georgia';
  if (fontFamily === 'display') return 'Segoe UI';
  return 'Calibri';
}

function cleanHex(hex: string): string {
  const c = String(hex || '#0F172A').replace('#', '').trim();
  return /^[0-9A-Fa-f]{6}$/.test(c) ? c.toUpperCase() : '0F172A';
}

export async function buildWordFileFromCoverLetter(params: {
  formData: CoverLetterFormData;
  layout: CoverLetterLayout;
  accentColor: string;
  fontFamily: CvFontFamily;
  fileName: string;
}): Promise<File> {
  const { formData, layout, accentColor, fontFamily, fileName } = params;
  const accentHex = cleanHex(accentColor);
  const docxFont = resolveDocxFont(fontFamily);

  const contactParts = [formData.email, formData.phone, formData.location].filter(Boolean);
  const dateText =
    formData.location && formData.letterDate
      ? `${formData.location}, le ${formData.letterDate}`
      : formData.letterDate || '';

  const makeTextRun = (
    text: string,
    opts?: {
      bold?: boolean;
      italics?: boolean;
      size?: number;
      color?: string;
    }
  ) =>
    new TextRun({
      text,
      font: docxFont,
      bold: opts?.bold,
      italics: opts?.italics,
      size: opts?.size ?? 22,
      color: opts?.color ?? '1E293B',
    });

  const bodyChildren: (Paragraph | Table)[] = [];

  if (layout === 'modern-header') {
    bodyChildren.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: accentHex },
                margins: { top: 260, bottom: 260, left: 320, right: 320 },
                borders: {
                  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                },
                children: [
                  new Paragraph({
                    spacing: { after: 60 },
                    children: [
                      makeTextRun(formData.fullName || 'Candidat', {
                        bold: true,
                        size: 36,
                        color: 'FFFFFF',
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 80 },
                    children: [
                      makeTextRun(formData.targetJobTitle || 'Candidature professionnelle', {
                        size: 22,
                        color: 'E2E8F0',
                      }),
                    ],
                  }),
                  new Paragraph({
                    children: [
                      makeTextRun(contactParts.join('  •  '), {
                        size: 18,
                        color: 'FFFFFF',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );
    bodyChildren.push(new Paragraph({ spacing: { after: 220 } }));
  } else if (layout === 'sidebar-accent') {
    const leftSideChildren: Paragraph[] = [
      new Paragraph({
        spacing: { after: 100 },
        children: [
          makeTextRun(formData.fullName || 'Candidat', {
            bold: true,
            size: 28,
            color: 'FFFFFF',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 220 },
        children: [
          makeTextRun(formData.targetJobTitle || '', {
            size: 20,
            color: 'E2E8F0',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 80 },
        children: [
          makeTextRun('COORDONNÉES', {
            bold: true,
            size: 18,
            color: 'CBD5E1',
          }),
        ],
      }),
      ...contactParts.map(
        (c) =>
          new Paragraph({
            spacing: { after: 80 },
            children: [makeTextRun(c, { size: 18, color: 'FFFFFF' })],
          })
      ),
    ];

    if (formData.companyName) {
      leftSideChildren.push(
        new Paragraph({
          spacing: { before: 220, after: 80 },
          children: [makeTextRun('ENTREPRISE CIBLÉE', { bold: true, size: 18, color: 'CBD5E1' })],
        }),
        new Paragraph({
          spacing: { after: 60 },
          children: [makeTextRun(formData.companyName, { bold: true, size: 20, color: 'FFFFFF' })],
        })
      );
      if (formData.recipientName) {
        leftSideChildren.push(
          new Paragraph({
            children: [
              makeTextRun(
                `${formData.recipientName}${formData.recipientRole ? ` — ${formData.recipientRole}` : ''}`,
                { size: 18, color: 'E2E8F0' }
              ),
            ],
          })
        );
      }
    }

    const rightMainChildren: Paragraph[] = [];
    if (dateText) {
      rightMainChildren.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          spacing: { after: 240 },
          children: [makeTextRun(dateText, { size: 20, color: '475569' })],
        })
      );
    }
    rightMainChildren.push(
      new Paragraph({
        spacing: { after: 220 },
        children: [makeTextRun(formData.subjectLine || 'Objet : Candidature', { bold: true, size: 24, color: accentHex })],
      }),
      new Paragraph({
        spacing: { after: 200 },
        children: [makeTextRun(formData.salutation || 'Madame, Monsieur,', { size: 22 })],
      }),
      ...(formData.bodyParagraphs || []).map(
        (p) =>
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 180, line: 320 },
            children: [makeTextRun(p, { size: 22 })],
          })
      ),
      new Paragraph({
        spacing: { before: 120, after: 280, line: 320 },
        children: [makeTextRun(formData.closingFormula || '', { size: 22 })],
      }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [makeTextRun(formData.fullName || '', { bold: true, size: 24, color: accentHex })],
      })
    );

    bodyChildren.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 32, type: WidthType.PERCENTAGE },
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: accentHex },
                margins: { top: 280, bottom: 280, left: 220, right: 220 },
                borders: {
                  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                },
                children: leftSideChildren,
              }),
              new TableCell({
                width: { size: 68, type: WidthType.PERCENTAGE },
                margins: { top: 280, bottom: 280, left: 320, right: 160 },
                borders: {
                  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
                },
                children: rightMainChildren,
              }),
            ],
          }),
        ],
      })
    );
  } else {
    // Classic or Executive-framed
    const isFramed = layout === 'executive-framed';
    bodyChildren.push(
      new Paragraph({
        alignment: isFramed ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 60 },
        children: [
          makeTextRun(formData.fullName || 'Candidat', {
            bold: true,
            size: isFramed ? 34 : 30,
            color: accentHex,
          }),
        ],
      }),
      new Paragraph({
        alignment: isFramed ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 180 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 8, color: accentHex },
        },
        children: [
          makeTextRun(contactParts.join('  |  '), {
            size: 19,
            color: '475569',
          }),
        ],
      })
    );
  }

  if (layout !== 'sidebar-accent') {
    if (formData.companyName || formData.recipientName) {
      bodyChildren.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          spacing: { before: 140, after: 40 },
          children: [
            makeTextRun(
              formData.recipientName
                ? `À l'attention de ${formData.recipientName}`
                : "À l'attention du Service Recrutement",
              { bold: true, size: 21 }
            ),
          ],
        })
      );
      if (formData.recipientRole) {
        bodyChildren.push(
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 40 },
            children: [makeTextRun(formData.recipientRole, { size: 20, color: '475569' })],
          })
        );
      }
      if (formData.companyName) {
        bodyChildren.push(
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 180 },
            children: [makeTextRun(formData.companyName, { bold: true, size: 21, color: accentHex })],
          })
        );
      }
    }

    if (dateText) {
      bodyChildren.push(
        new Paragraph({
          alignment: AlignmentType.RIGHT,
          spacing: { after: 220 },
          children: [makeTextRun(dateText, { italics: true, size: 20, color: '475569' })],
        })
      );
    }

    bodyChildren.push(
      new Paragraph({
        spacing: { after: 220 },
        children: [
          makeTextRun(formData.subjectLine || 'Objet : Candidature', {
            bold: true,
            size: 24,
            color: accentHex,
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 200 },
        children: [makeTextRun(formData.salutation || 'Madame, Monsieur,', { size: 22 })],
      }),
      ...(formData.bodyParagraphs || []).map(
        (p) =>
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 200, line: 340 },
            children: [makeTextRun(p, { size: 22 })],
          })
      ),
      new Paragraph({
        spacing: { before: 140, after: 320, line: 340 },
        children: [makeTextRun(formData.closingFormula || '', { size: 22 })],
      }),
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          makeTextRun(formData.fullName || '', {
            bold: true,
            size: 24,
            color: accentHex,
          }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: layout === 'modern-header' || layout === 'sidebar-accent' ? 500 : 1000,
              bottom: 1000,
              left: layout === 'sidebar-accent' ? 500 : 1100,
              right: layout === 'sidebar-accent' ? 700 : 1100,
            },
          },
        },
        children: bodyChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  const safeName = fileName.toLowerCase().endsWith('.docx') ? fileName : `${fileName}.docx`;
  return new File([blob], safeName, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export async function downloadCoverLetterAsWord(params: {
  formData: CoverLetterFormData;
  layout: CoverLetterLayout;
  accentColor: string;
  fontFamily: CvFontFamily;
  fileName: string;
}): Promise<void> {
  const file = await buildWordFileFromCoverLetter(params);
  triggerBlobDownload(file, file.name);
}
