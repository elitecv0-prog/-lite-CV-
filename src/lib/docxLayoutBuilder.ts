import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import {
  deduplicateEducationAndCertifications,
  keepCertificationDateTogether,
  parseCertificationEntry,
} from './cvContentRules.ts';
import { computeCvDensity } from './cvDensity.ts';
import {
  formatCvPeriodForFormat,
  getCvSectionHeadings,
  normalizeCvFormat,
  type CvSectionHeadings,
} from './cvFormat.ts';
import { formatLanguageDisplayLabel } from './languageUtils.ts';
import type { CvData, CvEducation, CvExperience, CvProject } from '../types/cv.ts';

export interface DocxLayoutMeta {
  layoutStyle?: 'two-col-left' | 'two-col-right' | 'top-banner' | 'single-col';
  accentHex?: string;
  sidebarBgHex?: string;
  sidebarTextLight?: boolean;
  fontFamily?: 'Calibri' | 'Georgia' | 'Arial';
  extraSections?: { title: string; items: string[] }[];
}

function normalizeHex(hex: string | undefined, fallback: string): string {
  const cleaned = (hex || '').replace('#', '').trim().toUpperCase();
  return /^[0-9A-F]{6}$/.test(cleaned) ? cleaned : fallback;
}

function sc(val: number, scale: number): number {
  return Math.max(20, Math.round(val * scale));
}

function hp(pt: number): number {
  return Math.max(16, Math.round(pt * 2));
}

interface DocxTypoSizes {
  bodyHp: number;
  headingHp: number;
  sbHeadingHp: number;
  expTitleHp: number;
  metaHp: number;
  nameHp: number;
  sidebarNameHp: number;
  headlineHp: number;
  lineSpacing: number;
}

interface MeasuredParaGroup {
  sectionKey: 'header' | 'summary' | 'exp' | 'edu' | 'proj' | 'extra';
  paragraphs: Paragraph[];
  estTwips: number;
}

function estimateTextTwips(
  text: string,
  fontHp: number,
  lineSpacing: number,
  charsPerLine: number,
  beforeTwips = 0,
  afterTwips = 0
): number {
  const len = (text || '').trim().length;
  const lines = Math.max(1, Math.ceil(len / Math.max(18, charsPerLine)));
  const pt = fontHp / 2;
  const singleLineTwips = pt * 20 * (lineSpacing / 240);
  return Math.round(beforeTwips + afterTwips + lines * singleLineTwips);
}

function buildSectionHeading(
  title: string,
  colorHex: string,
  borderColorHex: string,
  font: string,
  sizeHp: number,
  spacingScale: number
): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    keepNext: true,
    keepLines: true,
    spacing: { before: sc(180, spacingScale), after: sc(75, spacingScale) },
    border: {
      bottom: {
        color: borderColorHex,
        space: 3,
        style: BorderStyle.SINGLE,
        size: 6,
      },
    },
    children: [
      new TextRun({
        text: title.toUpperCase(),
        bold: true,
        color: colorHex,
        size: sizeHp,
        font,
      }),
    ],
  });
}

function buildSingleExperienceParagraphs(
  exp: CvExperience,
  cv: CvData,
  accentHex: string,
  font: string,
  spacingScale: number,
  typo: DocxTypoSizes,
  charsPerLine: number
): { paragraphs: Paragraph[]; estTwips: number } {
  const out: Paragraph[] = [];
  let estTwips = 0;
  const validHighlights = (exp.highlights || []).map((h) => h.trim()).filter(Boolean);
  const hasMetaLine = Boolean(exp.period?.trim() || exp.location?.trim());

  const roleCompanyText = [exp.role, exp.company].filter(Boolean).join(' — ');
  out.push(
    new Paragraph({
      keepNext: hasMetaLine || validHighlights.length > 0,
      keepLines: true,
      spacing: { before: sc(105, spacingScale), after: sc(30, spacingScale) },
      children: [
        ...(exp.role
          ? [
              new TextRun({
                text: exp.role,
                bold: true,
                size: typo.expTitleHp,
                color: '0F172A',
                font,
              }),
            ]
          : []),
        ...(exp.company
          ? [
              new TextRun({
                text: exp.role ? ` — ${exp.company}` : exp.company,
                bold: true,
                size: typo.bodyHp,
                color: accentHex,
                font,
              }),
            ]
          : []),
      ],
    })
  );
  estTwips += estimateTextTwips(
    roleCompanyText,
    typo.expTitleHp,
    240,
    charsPerLine,
    sc(105, spacingScale),
    sc(30, spacingScale)
  );

  if (hasMetaLine) {
    const metaText = [
      exp.period ? formatCvPeriodForFormat(exp.period, cv) : '',
      exp.location,
    ]
      .filter(Boolean)
      .join(' · ');
    out.push(
      new Paragraph({
        keepNext: validHighlights.length > 0,
        keepLines: true,
        spacing: { after: sc(45, spacingScale) },
        children: [
          new TextRun({
            text: metaText,
            italics: true,
            size: typo.metaHp,
            color: '64748B',
            font,
          }),
        ],
      })
    );
    estTwips += estimateTextTwips(metaText, typo.metaHp, 240, charsPerLine, 0, sc(45, spacingScale));
  }

  validHighlights.forEach((h, idx) => {
    out.push(
      new Paragraph({
        bullet: { level: 0 },
        keepLines: true,
        // Keep title + meta + at least first 2 highlights together; allow splitting long lists cleanly afterwards
        keepNext: idx === 0 && validHighlights.length > 1,
        spacing: { after: sc(35, spacingScale), line: typo.lineSpacing },
        children: [
          new TextRun({
            text: h,
            size: typo.bodyHp,
            color: '334155',
            font,
          }),
        ],
      })
    );
    estTwips += estimateTextTwips(
      h,
      typo.bodyHp,
      typo.lineSpacing,
      Math.max(20, charsPerLine - 4),
      0,
      sc(35, spacingScale)
    );
  });

  return { paragraphs: out, estTwips };
}

function buildSingleEducationParagraphs(
  edu: CvEducation,
  cv: CvData,
  accentHex: string,
  font: string,
  spacingScale: number,
  typo: DocxTypoSizes,
  charsPerLine: number
): { paragraphs: Paragraph[]; estTwips: number } {
  const out: Paragraph[] = [];
  let estTwips = 0;
  const hasDetails = Boolean(edu.period?.trim() || edu.details?.trim());
  const titleText = [edu.degree, edu.school].filter(Boolean).join(' — ');

  out.push(
    new Paragraph({
      keepNext: hasDetails,
      keepLines: true,
      spacing: { before: sc(85, spacingScale), after: sc(30, spacingScale) },
      children: [
        ...(edu.degree
          ? [
              new TextRun({
                text: edu.degree,
                bold: true,
                size: typo.expTitleHp,
                color: '0F172A',
                font,
              }),
            ]
          : []),
        ...(edu.school
          ? [
              new TextRun({
                text: edu.degree ? ` — ${edu.school}` : edu.school,
                size: typo.bodyHp,
                color: accentHex,
                bold: true,
                font,
              }),
            ]
          : []),
      ],
    })
  );
  estTwips += estimateTextTwips(
    titleText,
    typo.expTitleHp,
    240,
    charsPerLine,
    sc(85, spacingScale),
    sc(30, spacingScale)
  );

  if (hasDetails) {
    const detailsText = [
      edu.period ? formatCvPeriodForFormat(edu.period, cv) : '',
      edu.details,
    ]
      .filter(Boolean)
      .join(' · ');
    out.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(45, spacingScale) },
        children: [
          new TextRun({
            text: detailsText,
            size: typo.metaHp,
            color: '64748B',
            font,
          }),
        ],
      })
    );
    estTwips += estimateTextTwips(
      detailsText,
      typo.metaHp,
      240,
      charsPerLine,
      0,
      sc(45, spacingScale)
    );
  }

  return { paragraphs: out, estTwips };
}

function buildSingleProjectParagraphs(
  proj: CvProject,
  cv: CvData,
  accentHex: string,
  font: string,
  spacingScale: number,
  typo: DocxTypoSizes,
  charsPerLine: number
): { paragraphs: Paragraph[]; estTwips: number } {
  const out: Paragraph[] = [];
  let estTwips = 0;
  const fmtPeriod = proj.period ? formatCvPeriodForFormat(proj.period, cv) : '';
  const headText = [proj.title, proj.role, fmtPeriod].filter(Boolean).join(' — ');

  out.push(
    new Paragraph({
      keepNext: Boolean(proj.description),
      keepLines: true,
      spacing: { before: sc(80, spacingScale), after: sc(30, spacingScale) },
      children: [
        ...(proj.title
          ? [
              new TextRun({
                text: proj.title,
                bold: true,
                size: typo.expTitleHp,
                color: '0F172A',
                font,
              }),
            ]
          : []),
        ...(proj.role
          ? [
              new TextRun({
                text: proj.title ? ` — ${proj.role}` : proj.role,
                size: typo.bodyHp,
                color: accentHex,
                font,
              }),
            ]
          : []),
        ...(fmtPeriod
          ? [new TextRun({ text: ` (${fmtPeriod})`, size: typo.metaHp, color: '64748B', font })]
          : []),
      ],
    })
  );
  estTwips += estimateTextTwips(
    headText,
    typo.expTitleHp,
    240,
    charsPerLine,
    sc(80, spacingScale),
    sc(30, spacingScale)
  );

  if (proj.description) {
    out.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(55, spacingScale), line: typo.lineSpacing },
        children: [
          new TextRun({ text: proj.description, size: typo.bodyHp, color: '334155', font }),
        ],
      })
    );
    estTwips += estimateTextTwips(
      proj.description,
      typo.bodyHp,
      typo.lineSpacing,
      charsPerLine,
      0,
      sc(55, spacingScale)
    );
  }

  return { paragraphs: out, estTwips };
}

function buildExperienceParagraphs(
  cv: CvData,
  accentHex: string,
  font: string,
  spacingScale: number,
  typo: DocxTypoSizes,
  headings: CvSectionHeadings
): Paragraph[] {
  const out: Paragraph[] = [];
  const valid = (cv.experiences || []).filter(
    (e) => e.role || e.company || e.period || e.highlights?.some(Boolean)
  );
  if (valid.length === 0) return out;

  out.push(
    buildSectionHeading(
      headings.experience,
      accentHex,
      accentHex,
      font,
      typo.headingHp,
      spacingScale
    )
  );
  for (const exp of valid) {
    out.push(
      ...buildSingleExperienceParagraphs(exp, cv, accentHex, font, spacingScale, typo, 74).paragraphs
    );
  }
  return out;
}

function buildEducationParagraphs(
  cv: CvData,
  accentHex: string,
  font: string,
  spacingScale: number,
  typo: DocxTypoSizes,
  headings: CvSectionHeadings
): Paragraph[] {
  const out: Paragraph[] = [];
  const valid = (cv.education || []).filter(
    (ed) => ed.degree || ed.school || ed.period || ed.details
  );
  if (valid.length === 0) return out;

  out.push(
    buildSectionHeading(headings.education, accentHex, accentHex, font, typo.headingHp, spacingScale)
  );
  for (const edu of valid) {
    out.push(
      ...buildSingleEducationParagraphs(edu, cv, accentHex, font, spacingScale, typo, 74).paragraphs
    );
  }
  return out;
}

function buildProjectsParagraphs(
  cv: CvData,
  accentHex: string,
  font: string,
  spacingScale: number,
  typo: DocxTypoSizes,
  headings: CvSectionHeadings
): Paragraph[] {
  const out: Paragraph[] = [];
  const valid = (cv.projects || []).filter((p) => p.title || p.description || p.role);
  if (valid.length === 0) return out;

  out.push(
    buildSectionHeading(
      headings.projects,
      accentHex,
      accentHex,
      font,
      typo.headingHp,
      spacingScale
    )
  );
  for (const proj of valid) {
    out.push(
      ...buildSingleProjectParagraphs(proj, cv, accentHex, font, spacingScale, typo, 74).paragraphs
    );
  }
  return out;
}

function buildExtraSectionsParagraphs(
  extraSections: { title: string; items: string[] }[] | undefined,
  accentHex: string,
  font: string,
  spacingScale: number,
  typo: DocxTypoSizes
): Paragraph[] {
  const out: Paragraph[] = [];
  if (!extraSections || extraSections.length === 0) return out;
  for (const sec of extraSections) {
    const items = (sec.items || []).map((i) => i.trim()).filter(Boolean);
    if (!sec.title || items.length === 0) continue;
    out.push(
      buildSectionHeading(sec.title, accentHex, accentHex, font, typo.headingHp, spacingScale)
    );
    for (const item of items) {
      out.push(
        new Paragraph({
          bullet: { level: 0 },
          keepLines: true,
          spacing: { after: sc(35, spacingScale), line: typo.lineSpacing },
          children: [new TextRun({ text: item, size: typo.bodyHp, color: '334155', font })],
        })
      );
    }
  }
  return out;
}

function buildMetaParagraphs(
  cv: CvData,
  font: string,
  headingHex: string,
  borderHex: string,
  bodyHex: string,
  spacingScale: number,
  typo: DocxTypoSizes,
  headings: CvSectionHeadings,
  hideSkillBars: boolean,
  asList = false,
  inSidebar = false
): { paragraphs: Paragraph[]; estTwips: number } {
  const out: Paragraph[] = [];
  let estTwips = 0;
  const headHp = inSidebar ? typo.sbHeadingHp : typo.headingHp;
  const charsPerLine = inSidebar ? 34 : 74;
  const headingTwips = sc(180, spacingScale) + sc(75, spacingScale) + 280;

  if (cv.skills && cv.skills.length > 0) {
    out.push(
      buildSectionHeading(headings.skills, headingHex, borderHex, font, headHp, spacingScale)
    );
    estTwips += headingTwips;
    if (asList || hideSkillBars) {
      for (const s of cv.skills) {
        out.push(
          new Paragraph({
            keepLines: true,
            spacing: { after: sc(35, spacingScale) },
            children: [new TextRun({ text: `• ${s}`, size: typo.metaHp, color: bodyHex, font })],
          })
        );
        estTwips += estimateTextTwips(`• ${s}`, typo.metaHp, 240, charsPerLine, 0, sc(35, spacingScale));
      }
    } else {
      const joined = cv.skills.join('  •  ');
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(85, spacingScale), line: typo.lineSpacing },
          children: [
            new TextRun({
              text: joined,
              size: typo.metaHp,
              color: bodyHex,
              font,
            }),
          ],
        })
      );
      estTwips += estimateTextTwips(
        joined,
        typo.metaHp,
        typo.lineSpacing,
        charsPerLine,
        0,
        sc(85, spacingScale)
      );
    }
  }

  if (cv.languages && cv.languages.length > 0) {
    out.push(
      buildSectionHeading(headings.languages, headingHex, borderHex, font, headHp, spacingScale)
    );
    estTwips += headingTwips;
    const gaugeColor = bodyHex === 'F1F5F9' ? 'E2E8F0' : headingHex;
    const langCtx: 'fr' | 'en' = headings.languages === 'Languages' ? 'en' : 'fr';
    for (const rawLang of cv.languages) {
      const { display, dots, hasLevel } = formatLanguageDisplayLabel(rawLang, langCtx);
      const sepIdx = display.indexOf(' — ');
      const langName = sepIdx >= 0 ? display.slice(0, sepIdx) : display;
      const langLevel = sepIdx >= 0 ? display.slice(sepIdx) : '';
      const dotBar = !hideSkillBars && hasLevel ? `  ${'●'.repeat(dots)}${'○'.repeat(5 - dots)}` : '';

      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(35, spacingScale) },
          children: [
            new TextRun({ text: '• ', size: typo.metaHp, color: bodyHex, font }),
            new TextRun({ text: langName, bold: true, size: typo.metaHp, color: bodyHex, font }),
            ...(langLevel
              ? [new TextRun({ text: langLevel, size: typo.metaHp, color: bodyHex, font })]
              : []),
            ...(dotBar
              ? [
                  new TextRun({
                    text: dotBar,
                    size: Math.max(15, typo.metaHp - 3),
                    color: gaugeColor,
                    font,
                  }),
                ]
              : []),
          ],
        })
      );
      estTwips += estimateTextTwips(
        `${display}${dotBar}`,
        typo.metaHp,
        240,
        charsPerLine,
        0,
        sc(35, spacingScale)
      );
    }
  }

  if (cv.qualities && cv.qualities.length > 0) {
    out.push(
      buildSectionHeading(headings.qualities, headingHex, borderHex, font, headHp, spacingScale)
    );
    estTwips += headingTwips;
    const joined = cv.qualities.join('  •  ');
    out.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(75, spacingScale) },
        children: [
          new TextRun({
            text: joined,
            size: typo.metaHp,
            color: bodyHex,
            font,
          }),
        ],
      })
    );
    estTwips += estimateTextTwips(joined, typo.metaHp, 240, charsPerLine, 0, sc(75, spacingScale));
  }

  if (cv.certifications && cv.certifications.length > 0) {
    out.push(
      buildSectionHeading(
        headings.certifications,
        headingHex,
        borderHex,
        font,
        headHp,
        spacingScale
      )
    );
    estTwips += headingTwips;
    const certTitleHex = inSidebar ? headingHex : '0F172A';
    const certOrgHex = inSidebar ? bodyHex : headingHex;
    const certDateHex = inSidebar ? bodyHex : '64748B';
    const certDateHp = Math.max(15, typo.metaHp - 2);

    for (const cert of cv.certifications) {
      const parsed = parseCertificationEntry(cert);
      const titleText = parsed.title || cert;
      const issuerText = parsed.issuer;
      const rawDateText = parsed.date ? formatCvPeriodForFormat(parsed.date, cv) : '';
      const dateText = rawDateText ? keepCertificationDateTogether(rawDateText) : '';
      const hasSubLines = Boolean(issuerText || dateText);

      out.push(
        new Paragraph({
          keepNext: hasSubLines,
          keepLines: true,
          spacing: { after: hasSubLines ? sc(16, spacingScale) : sc(45, spacingScale) },
          children: [
            new TextRun({
              text: `• ${titleText}`,
              bold: true,
              size: typo.metaHp,
              color: certTitleHex,
              font,
            }),
          ],
        })
      );
      estTwips += estimateTextTwips(
        `• ${titleText}`,
        typo.metaHp,
        240,
        charsPerLine,
        0,
        hasSubLines ? sc(16, spacingScale) : sc(45, spacingScale)
      );

      if (issuerText) {
        out.push(
          new Paragraph({
            keepNext: Boolean(dateText),
            keepLines: true,
            indent: { left: 160 },
            spacing: { after: dateText ? sc(14, spacingScale) : sc(45, spacingScale) },
            children: [
              new TextRun({
                text: issuerText,
                size: typo.metaHp,
                color: certOrgHex,
                font,
              }),
            ],
          })
        );
        estTwips += estimateTextTwips(
          issuerText,
          typo.metaHp,
          240,
          Math.max(20, charsPerLine - 3),
          0,
          dateText ? sc(14, spacingScale) : sc(45, spacingScale)
        );
      }

      if (dateText) {
        out.push(
          new Paragraph({
            keepLines: true,
            indent: { left: 160 },
            spacing: { after: sc(45, spacingScale) },
            children: [
              new TextRun({
                text: dateText,
                size: certDateHp,
                color: certDateHex,
                font,
              }),
            ],
          })
        );
        estTwips += estimateTextTwips(
          dateText,
          certDateHp,
          240,
          Math.max(20, charsPerLine - 3),
          0,
          sc(45, spacingScale)
        );
      }
    }
  }

  if (cv.interests && cv.interests.length > 0) {
    out.push(
      buildSectionHeading(
        headings.interests,
        headingHex,
        borderHex,
        font,
        headHp,
        spacingScale
      )
    );
    estTwips += headingTwips;
    const joined = cv.interests.join('  ·  ');
    out.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(75, spacingScale) },
        children: [
          new TextRun({
            text: joined,
            size: typo.metaHp,
            color: bodyHex,
            font,
          }),
        ],
      })
    );
    estTwips += estimateTextTwips(joined, typo.metaHp, 240, charsPerLine, 0, sc(75, spacingScale));
  }

  return { paragraphs: out, estTwips };
}

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

function formatDocxPhoneNoBreak(phone: string): string {
  return phone
    .trim()
    .split(/(\s*[/|;]\s*)/)
    .map((part) => {
      if (/^\s*[/|;]\s*$/.test(part)) {
        return ` ${part.trim()} `;
      }
      return part.trim().replace(/ /g, '\u00A0').replace(/-/g, '\u2011');
    })
    .join('');
}

function formatDocxEmailBreakAtAt(email: string): string {
  const clean = email.trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean.replace(/-/g, '\u2011');
  const local = clean.slice(0, atIdx).replace(/-/g, '\u2011');
  const domain = clean.slice(atIdx + 1).replace(/-/g, '\u2011');
  return `${local}@\u200B${domain}`;
}

export function buildLayoutPreservingDocxDocument(
  rawCv: CvData,
  meta: DocxLayoutMeta = {}
): Document {
  const cv = deduplicateEducationAndCertifications(rawCv);
  const accentHex = normalizeHex(meta.accentHex, '1D4ED8');
  const layoutStyle = meta.layoutStyle || 'single-col';
  const font = meta.fontFamily || (cv.fontFamily === 'serif' ? 'Georgia' : 'Calibri');

  const formatMeta = normalizeCvFormat(cv);
  const headings = getCvSectionHeadings(cv);
  const isLetter = formatMeta.pageFormat === 'letter';
  const pageSizeDxa = formatMeta.docxPageSizeDxa;

  const density = computeCvDensity(cv);
  const spacingScale = density.docxScale;
  const bodyHp = hp(density.bodySizePt);
  const headingHp = hp(density.headingSizePt);
  const typo: DocxTypoSizes = {
    bodyHp,
    headingHp,
    sbHeadingHp: Math.min(headingHp, bodyHp + 3), // Keep sidebar headings compact so they never crush 1 word/line
    expTitleHp: hp(density.expTitleSizePt),
    metaHp: hp(density.metaSizePt),
    nameHp: hp(density.nameSizePt),
    sidebarNameHp: hp(density.sidebarNameSizePt),
    headlineHp: hp(density.headlineSizePt),
    lineSpacing: Math.round(density.lineHeight * 240),
  };

  const typedContacts: { kind: 'email' | 'phone' | 'location' | 'website'; value: string }[] = [
    ...(cv.email?.trim()
      ? [{ kind: 'email' as const, value: formatDocxEmailBreakAtAt(cv.email) }]
      : []),
    ...(cv.phone?.trim()
      ? [{ kind: 'phone' as const, value: formatDocxPhoneNoBreak(cv.phone) }]
      : []),
    ...(cv.location?.trim() ? [{ kind: 'location' as const, value: cv.location.trim() }] : []),
    ...(cv.website?.trim() ? [{ kind: 'website' as const, value: cv.website.trim() }] : []),
  ];
  const contacts = typedContacts.map((c) => c.value);

  // TWO-COLUMN LEFT OR RIGHT: Wide ~37% sidebar + full-width main continuation after sidebar finishes!
  if (layoutStyle === 'two-col-left' || layoutStyle === 'two-col-right') {
    const sidebarBgHex = normalizeHex(meta.sidebarBgHex, accentHex);
    const lightText = meta.sidebarTextLight !== false;
    const sbHeadingHex = lightText ? 'FFFFFF' : accentHex;
    const sbBorderHex = lightText ? 'CBD5E1' : accentHex;
    const sbBodyHex = lightText ? 'F1F5F9' : '1E293B';

    const sidebarChildren: Paragraph[] = [];
    let sidebarTwips = 520; // Cell vertical margins

    if (layoutStyle === 'two-col-left') {
      sidebarChildren.push(
        new Paragraph({
          keepNext: true,
          spacing: { after: sc(50, spacingScale) },
          children: [
            new TextRun({
              text: cv.fullName || '',
              bold: true,
              size: typo.sidebarNameHp,
              color: sbHeadingHex,
              font,
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: sc(110, spacingScale) },
          children: [
            new TextRun({
              text: cv.headline || '',
              bold: true,
              size: typo.headlineHp,
              color: sbBodyHex,
              font,
            }),
          ],
        })
      );
      sidebarTwips +=
        estimateTextTwips(cv.fullName || '', typo.sidebarNameHp, 240, 22, 0, sc(50, spacingScale)) +
        estimateTextTwips(cv.headline || '', typo.headlineHp, 240, 28, 0, sc(110, spacingScale));

      if (typedContacts.length > 0) {
        sidebarChildren.push(
          buildSectionHeading(
            headings.contact,
            sbHeadingHex,
            sbBorderHex,
            font,
            typo.sbHeadingHp,
            spacingScale
          )
        );
        sidebarTwips += sc(180, spacingScale) + sc(75, spacingScale) + 280;
        for (const c of typedContacts) {
          const contactHp =
            c.kind === 'email'
              ? Math.max(14, typo.metaHp - (c.value.length > 26 ? 3 : 2))
              : c.kind === 'phone'
              ? Math.max(14, typo.metaHp - (c.value.length > 18 ? 3 : 2))
              : c.kind === 'website'
              ? Math.max(14, typo.metaHp - 2)
              : typo.metaHp;
          sidebarChildren.push(
            new Paragraph({
              keepLines: true,
              spacing: { after: sc(35, spacingScale) },
              children: [new TextRun({ text: c.value, size: contactHp, color: sbBodyHex, font })],
            })
          );
          sidebarTwips += estimateTextTwips(c.value, contactHp, 240, 32, 0, sc(35, spacingScale));
        }
      }
    }

    const metaRes = buildMetaParagraphs(
      cv,
      font,
      sbHeadingHex,
      sbBorderHex,
      sbBodyHex,
      spacingScale,
      typo,
      headings,
      formatMeta.hideSkillBars,
      true,
      true
    );
    sidebarChildren.push(...metaRes.paragraphs);
    sidebarTwips += metaRes.estTwips;

    // Build ordered Main Groups so we can pair alongside sidebar and release remainder to 100% full width!
    const mainGroups: MeasuredParaGroup[] = [];
    const narrowCpl = Math.max(40, Math.round(52 - (density.bodySizePt - 10) * 2.5));

    if (layoutStyle === 'two-col-right') {
      const hdrParas: Paragraph[] = [
        new Paragraph({
          keepNext: true,
          spacing: { after: sc(50, spacingScale) },
          children: [
            new TextRun({
              text: cv.fullName || '',
              bold: true,
              size: typo.nameHp,
              color: '0F172A',
              font,
            }),
          ],
        }),
        new Paragraph({
          spacing: { after: sc(75, spacingScale) },
          children: [
            new TextRun({
              text: cv.headline || '',
              bold: true,
              size: typo.headlineHp,
              color: accentHex,
              font,
            }),
          ],
        }),
      ];
      let hdrTwips =
        estimateTextTwips(cv.fullName || '', typo.nameHp, 240, 36, 0, sc(50, spacingScale)) +
        estimateTextTwips(cv.headline || '', typo.headlineHp, 240, 46, 0, sc(75, spacingScale));
      if (contacts.length > 0) {
        const contactLine = contacts.join('  •  ');
        hdrParas.push(
          new Paragraph({
            spacing: { after: sc(130, spacingScale) },
            children: [
              new TextRun({
                text: contactLine,
                size: typo.metaHp,
                color: '475569',
                font,
              }),
            ],
          })
        );
        hdrTwips += estimateTextTwips(contactLine, typo.metaHp, 240, narrowCpl, 0, sc(130, spacingScale));
      }
      mainGroups.push({ sectionKey: 'header', paragraphs: hdrParas, estTwips: hdrTwips });
    }

    if (cv.summary) {
      const sumParas = [
        buildSectionHeading(
          headings.summary,
          accentHex,
          accentHex,
          font,
          typo.headingHp,
          spacingScale
        ),
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(110, spacingScale), line: typo.lineSpacing },
          children: [new TextRun({ text: cv.summary, size: typo.bodyHp, color: '1E293B', font })],
        }),
      ];
      const sumTwips =
        sc(180, spacingScale) +
        sc(75, spacingScale) +
        300 +
        estimateTextTwips(cv.summary, typo.bodyHp, typo.lineSpacing, narrowCpl, 0, sc(110, spacingScale));
      mainGroups.push({ sectionKey: 'summary', paragraphs: sumParas, estTwips: sumTwips });
    }

    const validExps = (cv.experiences || []).filter(
      (e) => e.role || e.company || e.period || e.highlights?.some(Boolean)
    );
    validExps.forEach((exp, idx) => {
      const built = buildSingleExperienceParagraphs(
        exp,
        cv,
        accentHex,
        font,
        spacingScale,
        typo,
        narrowCpl
      );
      if (idx === 0) {
        mainGroups.push({
          sectionKey: 'exp',
          paragraphs: [
            buildSectionHeading(
              headings.experience,
              accentHex,
              accentHex,
              font,
              typo.headingHp,
              spacingScale
            ),
            ...built.paragraphs,
          ],
          estTwips: built.estTwips + sc(180, spacingScale) + sc(75, spacingScale) + 300,
        });
      } else {
        mainGroups.push({ sectionKey: 'exp', paragraphs: built.paragraphs, estTwips: built.estTwips });
      }
    });

    const validEdu = (cv.education || []).filter(
      (ed) => ed.degree || ed.school || ed.period || ed.details
    );
    validEdu.forEach((edu, idx) => {
      const built = buildSingleEducationParagraphs(
        edu,
        cv,
        accentHex,
        font,
        spacingScale,
        typo,
        narrowCpl
      );
      if (idx === 0) {
        mainGroups.push({
          sectionKey: 'edu',
          paragraphs: [
            buildSectionHeading(
              headings.education,
              accentHex,
              accentHex,
              font,
              typo.headingHp,
              spacingScale
            ),
            ...built.paragraphs,
          ],
          estTwips: built.estTwips + sc(180, spacingScale) + sc(75, spacingScale) + 300,
        });
      } else {
        mainGroups.push({ sectionKey: 'edu', paragraphs: built.paragraphs, estTwips: built.estTwips });
      }
    });

    const validProj = (cv.projects || []).filter((p) => p.title || p.description || p.role);
    validProj.forEach((proj, idx) => {
      const built = buildSingleProjectParagraphs(
        proj,
        cv,
        accentHex,
        font,
        spacingScale,
        typo,
        narrowCpl
      );
      if (idx === 0) {
        mainGroups.push({
          sectionKey: 'proj',
          paragraphs: [
            buildSectionHeading(
              headings.projects,
              accentHex,
              accentHex,
              font,
              typo.headingHp,
              spacingScale
            ),
            ...built.paragraphs,
          ],
          estTwips: built.estTwips + sc(180, spacingScale) + sc(75, spacingScale) + 300,
        });
      } else {
        mainGroups.push({
          sectionKey: 'proj',
          paragraphs: built.paragraphs,
          estTwips: built.estTwips,
        });
      }
    });

    if (meta.extraSections && meta.extraSections.length > 0) {
      const extraParas = buildExtraSectionsParagraphs(
        meta.extraSections,
        accentHex,
        font,
        spacingScale,
        typo
      );
      if (extraParas.length > 0) {
        mainGroups.push({
          sectionKey: 'extra',
          paragraphs: extraParas,
          estTwips: extraParas.length * 420,
        });
      }
    }

    const pageHeightTwips = isLetter ? 15840 : 16838;
    const pageAvailTwips = pageHeightTwips - 840;
    const totalMainTwips = mainGroups.reduce((s, g) => s + g.estTwips, 0);
    const hasSmallTwoColTail =
      totalMainTwips > pageAvailTwips &&
      totalMainTwips % pageAvailTwips > 0 &&
      totalMainTwips % pageAvailTwips < pageHeightTwips * 0.15;

    const twoColMarginY = hasSmallTwoColTail ? 300 : 420;
    const twoColAvailAdjusted = pageHeightTwips - twoColMarginY * 2;
    const targetTableMainTwips =
      sidebarTwips <= twoColAvailAdjusted * 0.92 && totalMainTwips <= twoColAvailAdjusted * 0.96
        ? totalMainTwips // Entire 1-page CV stays cleanly in 2-col table
        : Math.max(sidebarTwips + 350, Math.min(twoColAvailAdjusted * 0.9, sidebarTwips + 1400));

    const topMainChildren: Paragraph[] = [];
    const bottomMainChildren: Paragraph[] = [];
    let accTwips = 460;
    let splitTriggered = false;
    let lastTopSection: MeasuredParaGroup['sectionKey'] | null = null;

    for (let i = 0; i < mainGroups.length; i++) {
      const g = mainGroups[i];
      if (!splitTriggered && (topMainChildren.length === 0 || accTwips + g.estTwips <= targetTableMainTwips)) {
        topMainChildren.push(...g.paragraphs);
        accTwips += g.estTwips;
        lastTopSection = g.sectionKey;
      } else {
        if (!splitTriggered) {
          splitTriggered = true;
          // If splitting mid-section, insert clean continuation heading before full-width continuation!
          if (g.sectionKey === lastTopSection) {
            const contTitle =
              g.sectionKey === 'exp'
                ? headings.experienceCont
                : g.sectionKey === 'edu'
                ? headings.educationCont
                : g.sectionKey === 'proj'
                ? headings.projectsCont
                : '';
            if (contTitle) {
              bottomMainChildren.push(
                buildSectionHeading(
                  contTitle,
                  accentHex,
                  accentHex,
                  font,
                  typo.headingHp,
                  spacingScale
                )
              );
            }
          }
        }
        bottomMainChildren.push(...g.paragraphs);
      }
    }

    // Wide ~37% sidebar width so headings never crush 1 word per line
    const sidebarWidth = isLetter ? 4218 : 4094;
    const mainWidth = isLetter ? 7182 : 6972;
    const totalTableWidth = sidebarWidth + mainWidth;

    const sidebarCell = new TableCell({
      width: { size: sidebarWidth, type: WidthType.DXA },
      verticalAlign: VerticalAlign.TOP,
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: sidebarBgHex },
      margins: { top: hasSmallTwoColTail ? 180 : 240, bottom: hasSmallTwoColTail ? 180 : 240, left: 200, right: 200 },
      children: sidebarChildren.length > 0 ? sidebarChildren : [new Paragraph('')],
    });

    const mainCell = new TableCell({
      width: { size: mainWidth, type: WidthType.DXA },
      verticalAlign: VerticalAlign.TOP,
      margins: { top: hasSmallTwoColTail ? 180 : 240, bottom: hasSmallTwoColTail ? 180 : 240, left: 250, right: 200 },
      children: topMainChildren.length > 0 ? topMainChildren : [new Paragraph('')],
    });

    const table = new Table({
      width: { size: totalTableWidth, type: WidthType.DXA },
      borders: NO_BORDERS,
      rows: [
        new TableRow({
          children:
            layoutStyle === 'two-col-left' ? [sidebarCell, mainCell] : [mainCell, sidebarCell],
        }),
      ],
    });

    return new Document({
      sections: [
        {
          properties: {
            page: {
              size: pageSizeDxa,
              margin: { top: twoColMarginY, bottom: twoColMarginY, left: 420, right: 420 },
            },
          },
          children: [table, ...bottomMainChildren],
        },
      ],
    });
  }

  // TOP BANNER OR SINGLE COLUMN LAYOUT (already full width, zero empty columns, zero forced breaks)
  const buildSingleOrBannerContent = (effectiveSpacingScale: number) => {
    const out: (Paragraph | Table)[] = [];
    let estTwips = 0;

    if (layoutStyle === 'top-banner') {
      const bannerBg = normalizeHex(meta.sidebarBgHex, accentHex);
      const bannerWidth = isLetter ? 10800 : 10466;
      const bannerTable = new Table({
        width: { size: bannerWidth, type: WidthType.DXA },
        borders: NO_BORDERS,
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({
                width: { size: bannerWidth, type: WidthType.DXA },
                shading: { type: ShadingType.CLEAR, color: 'auto', fill: bannerBg },
                margins: {
                  top: Math.round(240 * Math.min(1, effectiveSpacingScale)),
                  bottom: Math.round(240 * Math.min(1, effectiveSpacingScale)),
                  left: 280,
                  right: 280,
                },
                children: [
                  new Paragraph({
                    spacing: { after: 50 },
                    children: [
                      new TextRun({
                        text: cv.fullName || '',
                        bold: true,
                        size: typo.nameHp,
                        color: 'FFFFFF',
                        font,
                      }),
                    ],
                  }),
                  new Paragraph({
                    spacing: { after: 80 },
                    children: [
                      new TextRun({
                        text: cv.headline || '',
                        bold: true,
                        size: typo.headlineHp,
                        color: 'E2E8F0',
                        font,
                      }),
                    ],
                  }),
                  ...(contacts.length > 0
                    ? [
                        new Paragraph({
                          children: [
                            new TextRun({
                              text: contacts.join('  •  '),
                              size: typo.metaHp,
                              color: 'F1F5F9',
                              font,
                            }),
                          ],
                        }),
                      ]
                    : []),
                ],
              }),
            ],
          }),
        ],
      });
      out.push(bannerTable);
      out.push(
        new Paragraph({ spacing: { after: sc(60, effectiveSpacingScale) }, children: [] })
      );
      estTwips += 1700;
    } else {
      out.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          keepNext: true,
          spacing: { after: sc(60, effectiveSpacingScale) },
          children: [
            new TextRun({
              text: cv.fullName || '',
              bold: true,
              size: typo.nameHp,
              color: '0F172A',
              font,
            }),
          ],
        }),
        new Paragraph({
          keepNext: true,
          spacing: { after: sc(90, effectiveSpacingScale) },
          children: [
            new TextRun({
              text: cv.headline || '',
              bold: true,
              size: typo.headlineHp,
              color: accentHex,
              font,
            }),
          ],
        })
      );
      estTwips +=
        estimateTextTwips(cv.fullName || '', typo.nameHp, 240, 48, 0, sc(60, effectiveSpacingScale)) +
        estimateTextTwips(cv.headline || '', typo.headlineHp, 240, 62, 0, sc(90, effectiveSpacingScale));
      if (contacts.length > 0) {
        const contactLine = contacts.join('  •  ');
        out.push(
          new Paragraph({
            spacing: { after: sc(150, effectiveSpacingScale) },
            border: {
              bottom: {
                color: accentHex,
                space: 6,
                style: BorderStyle.SINGLE,
                size: 12,
              },
            },
            children: [
              new TextRun({
                text: contactLine,
                size: typo.metaHp,
                color: '475569',
                font,
              }),
            ],
          })
        );
        estTwips += estimateTextTwips(
          contactLine,
          typo.metaHp,
          240,
          74,
          0,
          sc(150, effectiveSpacingScale)
        );
      }
    }

    if (cv.summary) {
      out.push(
        buildSectionHeading(
          headings.summary,
          accentHex,
          accentHex,
          font,
          typo.headingHp,
          effectiveSpacingScale
        )
      );
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(110, effectiveSpacingScale), line: typo.lineSpacing },
          children: [new TextRun({ text: cv.summary, size: typo.bodyHp, color: '1E293B', font })],
        })
      );
      estTwips +=
        sc(180, effectiveSpacingScale) +
        sc(75, effectiveSpacingScale) +
        280 +
        estimateTextTwips(
          cv.summary,
          typo.bodyHp,
          typo.lineSpacing,
          74,
          0,
          sc(110, effectiveSpacingScale)
        );
    }

    const expParas = buildExperienceParagraphs(
      cv,
      accentHex,
      font,
      effectiveSpacingScale,
      typo,
      headings
    );
    const eduParas = buildEducationParagraphs(
      cv,
      accentHex,
      font,
      effectiveSpacingScale,
      typo,
      headings
    );
    const projParas = buildProjectsParagraphs(
      cv,
      accentHex,
      font,
      effectiveSpacingScale,
      typo,
      headings
    );
    const metaRes = buildMetaParagraphs(
      cv,
      font,
      accentHex,
      accentHex,
      '1E293B',
      effectiveSpacingScale,
      typo,
      headings,
      formatMeta.hideSkillBars,
      false,
      false
    );
    const extraParas = buildExtraSectionsParagraphs(
      meta.extraSections,
      accentHex,
      font,
      effectiveSpacingScale,
      typo
    );

    out.push(...expParas, ...eduParas, ...projParas, ...metaRes.paragraphs, ...extraParas);

    const validExps = (cv.experiences || []).filter(
      (e) => e.role || e.company || e.period || e.highlights?.some(Boolean)
    );
    if (validExps.length > 0) {
      estTwips += sc(180, effectiveSpacingScale) + sc(75, effectiveSpacingScale) + 280;
      for (const e of validExps) {
        estTwips += buildSingleExperienceParagraphs(
          e,
          cv,
          accentHex,
          font,
          effectiveSpacingScale,
          typo,
          74
        ).estTwips;
      }
    }
    const validEdus = (cv.education || []).filter(
      (ed) => ed.degree || ed.school || ed.period || ed.details
    );
    if (validEdus.length > 0) {
      estTwips += sc(180, effectiveSpacingScale) + sc(75, effectiveSpacingScale) + 280;
      for (const ed of validEdus) {
        estTwips += buildSingleEducationParagraphs(
          ed,
          cv,
          accentHex,
          font,
          effectiveSpacingScale,
          typo,
          74
        ).estTwips;
      }
    }
    const validProjs = (cv.projects || []).filter((p) => p.title || p.description || p.role);
    if (validProjs.length > 0) {
      estTwips += sc(180, effectiveSpacingScale) + sc(75, effectiveSpacingScale) + 280;
      for (const pr of validProjs) {
        estTwips += buildSingleProjectParagraphs(
          pr,
          cv,
          accentHex,
          font,
          effectiveSpacingScale,
          typo,
          74
        ).estTwips;
      }
    }
    estTwips += metaRes.estTwips + extraParas.length * 380;

    return { children: out, estTwips };
  };

  const singlePageHeightTwips = isLetter ? 15840 : 16838;
  const defaultAvailTwips = singlePageHeightTwips - 1280;
  const initialDoc = buildSingleOrBannerContent(spacingScale);
  const initialOverflowRatio =
    initialDoc.estTwips > defaultAvailTwips
      ? (initialDoc.estTwips % defaultAvailTwips) / singlePageHeightTwips
      : 0;

  // Never leave a tiny <15% orphan last page: tighten spacing & margins gently while keeping font size intact
  const shouldCompactSingleOrBanner =
    initialOverflowRatio > 0 && initialOverflowRatio < 0.15;
  const finalSingleResult = shouldCompactSingleOrBanner
    ? buildSingleOrBannerContent(Math.max(0.58, spacingScale * 0.72))
    : initialDoc;
  const singleMarginY = shouldCompactSingleOrBanner ? 440 : 640;

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: pageSizeDxa,
            margin: { top: singleMarginY, bottom: singleMarginY, left: 680, right: 680 },
          },
        },
        children: finalSingleResult.children,
      },
    ],
  });
}
