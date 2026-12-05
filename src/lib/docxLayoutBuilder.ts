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
import { computeCvDensity } from './cvDensity.ts';
import {
  formatCvPeriodForFormat,
  getCvSectionHeadings,
  normalizeCvFormat,
  type CvSectionHeadings,
} from './cvFormat.ts';
import { formatLanguageDisplayLabel } from './languageUtils.ts';
import type { CvData } from '../types/cv.ts';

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
  expTitleHp: number;
  metaHp: number;
  nameHp: number;
  sidebarNameHp: number;
  headlineHp: number;
  lineSpacing: number;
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
    spacing: { before: sc(200, spacingScale), after: sc(80, spacingScale) },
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
    const validHighlights = (exp.highlights || []).map((h) => h.trim()).filter(Boolean);
    const hasMetaLine = Boolean(exp.period || exp.location);

    out.push(
      new Paragraph({
        keepNext: hasMetaLine || validHighlights.length > 0,
        keepLines: true,
        spacing: { before: sc(110, spacingScale), after: sc(30, spacingScale) },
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

    if (hasMetaLine) {
      out.push(
        new Paragraph({
          keepNext: validHighlights.length > 0,
          keepLines: true,
          spacing: { after: sc(50, spacingScale) },
          children: [
            new TextRun({
              text: [
                exp.period ? formatCvPeriodForFormat(exp.period, cv) : '',
                exp.location,
              ]
                .filter(Boolean)
                .join(' · '),
              italics: true,
              size: typo.metaHp,
              color: '64748B',
              font,
            }),
          ],
        })
      );
    }

    validHighlights.forEach((h, idx) => {
      out.push(
        new Paragraph({
          bullet: { level: 0 },
          keepLines: true,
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
    });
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
    const hasDetails = Boolean(edu.period || edu.details);
    out.push(
      new Paragraph({
        keepNext: hasDetails,
        keepLines: true,
        spacing: { before: sc(90, spacingScale), after: sc(30, spacingScale) },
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
    if (hasDetails) {
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(50, spacingScale) },
          children: [
            new TextRun({
              text: [
                edu.period ? formatCvPeriodForFormat(edu.period, cv) : '',
                edu.details,
              ]
                .filter(Boolean)
                .join(' · '),
              size: typo.metaHp,
              color: '64748B',
              font,
            }),
          ],
        })
      );
    }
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
    const fmtPeriod = proj.period ? formatCvPeriodForFormat(proj.period, cv) : '';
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
    if (proj.description) {
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(60, spacingScale), line: typo.lineSpacing },
          children: [
            new TextRun({ text: proj.description, size: typo.bodyHp, color: '334155', font }),
          ],
        })
      );
    }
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
  asList = false
): Paragraph[] {
  const out: Paragraph[] = [];

  if (cv.skills && cv.skills.length > 0) {
    out.push(
      buildSectionHeading(headings.skills, headingHex, borderHex, font, typo.headingHp, spacingScale)
    );
    if (asList || hideSkillBars) {
      for (const s of cv.skills) {
        out.push(
          new Paragraph({
            keepLines: true,
            spacing: { after: sc(40, spacingScale) },
            children: [new TextRun({ text: `• ${s}`, size: typo.metaHp, color: bodyHex, font })],
          })
        );
      }
    } else {
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(90, spacingScale), line: typo.lineSpacing },
          children: [
            new TextRun({
              text: cv.skills.join('  •  '),
              size: typo.metaHp,
              color: bodyHex,
              font,
            }),
          ],
        })
      );
    }
  }

  if (cv.languages && cv.languages.length > 0) {
    out.push(
      buildSectionHeading(headings.languages, headingHex, borderHex, font, typo.headingHp, spacingScale)
    );
    const gaugeColor = bodyHex === 'F1F5F9' ? 'E2E8F0' : headingHex;
    for (const rawLang of cv.languages) {
      const { display, dots, hasLevel } = formatLanguageDisplayLabel(rawLang);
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
    }
  }

  if (cv.qualities && cv.qualities.length > 0) {
    out.push(
      buildSectionHeading(headings.qualities, headingHex, borderHex, font, typo.headingHp, spacingScale)
    );
    out.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(80, spacingScale) },
        children: [
          new TextRun({
            text: cv.qualities.join('  •  '),
            size: typo.metaHp,
            color: bodyHex,
            font,
          }),
        ],
      })
    );
  }

  if (cv.certifications && cv.certifications.length > 0) {
    out.push(
      buildSectionHeading(
        headings.certifications,
        headingHex,
        borderHex,
        font,
        typo.headingHp,
        spacingScale
      )
    );
    for (const cert of cv.certifications) {
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(35, spacingScale) },
          children: [new TextRun({ text: `• ${cert}`, size: typo.metaHp, color: bodyHex, font })],
        })
      );
    }
  }

  if (cv.interests && cv.interests.length > 0) {
    out.push(
      buildSectionHeading(
        headings.interests,
        headingHex,
        borderHex,
        font,
        typo.headingHp,
        spacingScale
      )
    );
    out.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(80, spacingScale) },
        children: [
          new TextRun({
            text: cv.interests.join('  ·  '),
            size: typo.metaHp,
            color: bodyHex,
            font,
          }),
        ],
      })
    );
  }

  return out;
}

const NO_BORDERS = {
  top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
};

export function buildLayoutPreservingDocxDocument(
  cv: CvData,
  meta: DocxLayoutMeta = {}
): Document {
  const accentHex = normalizeHex(meta.accentHex, '1D4ED8');
  const layoutStyle = meta.layoutStyle || 'single-col';
  const font = meta.fontFamily || (cv.fontFamily === 'serif' ? 'Georgia' : 'Calibri');

  const formatMeta = normalizeCvFormat(cv);
  const headings = getCvSectionHeadings(cv);
  const isLetter = formatMeta.pageFormat === 'letter';
  const pageSizeDxa = formatMeta.docxPageSizeDxa;

  const density = computeCvDensity(cv);
  const spacingScale = density.docxScale;
  const typo: DocxTypoSizes = {
    bodyHp: hp(density.bodySizePt),
    headingHp: hp(density.headingSizePt), // Strictly selected size + 2 pt
    expTitleHp: hp(density.expTitleSizePt),
    metaHp: hp(density.metaSizePt),
    nameHp: hp(density.nameSizePt),
    sidebarNameHp: hp(density.sidebarNameSizePt),
    headlineHp: hp(density.headlineSizePt),
    lineSpacing: Math.round(density.lineHeight * 240),
  };

  const contacts = [cv.email, cv.phone, cv.location, cv.website].filter(Boolean);

  // TWO-COLUMN LEFT OR RIGHT (Colored Sidebar top-aligned across full row + natural main flow)
  if (layoutStyle === 'two-col-left' || layoutStyle === 'two-col-right') {
    const sidebarBgHex = normalizeHex(meta.sidebarBgHex, accentHex);
    const lightText = meta.sidebarTextLight !== false;
    const sbHeadingHex = lightText ? 'FFFFFF' : accentHex;
    const sbBorderHex = lightText ? 'CBD5E1' : accentHex;
    const sbBodyHex = lightText ? 'F1F5F9' : '1E293B';

    const sidebarChildren: Paragraph[] = [];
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
          spacing: { after: sc(120, spacingScale) },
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

      if (contacts.length > 0) {
        sidebarChildren.push(
          buildSectionHeading(
            headings.contact,
            sbHeadingHex,
            sbBorderHex,
            font,
            typo.headingHp,
            spacingScale
          )
        );
        for (const c of contacts) {
          sidebarChildren.push(
            new Paragraph({
              spacing: { after: sc(40, spacingScale) },
              children: [new TextRun({ text: c, size: typo.metaHp, color: sbBodyHex, font })],
            })
          );
        }
      }
    }

    sidebarChildren.push(
      ...buildMetaParagraphs(
        cv,
        font,
        sbHeadingHex,
        sbBorderHex,
        sbBodyHex,
        spacingScale,
        typo,
        headings,
        formatMeta.hideSkillBars,
        true
      )
    );

    const mainChildren: Paragraph[] = [];
    if (layoutStyle === 'two-col-right') {
      mainChildren.push(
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
          spacing: { after: sc(80, spacingScale) },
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
      if (contacts.length > 0) {
        mainChildren.push(
          new Paragraph({
            spacing: { after: sc(140, spacingScale) },
            children: [
              new TextRun({
                text: contacts.join('  •  '),
                size: typo.metaHp,
                color: '475569',
                font,
              }),
            ],
          })
        );
      }
    }

    if (cv.summary) {
      mainChildren.push(
        buildSectionHeading(
          headings.summary,
          accentHex,
          accentHex,
          font,
          typo.headingHp,
          spacingScale
        )
      );
      mainChildren.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(120, spacingScale), line: typo.lineSpacing },
          children: [new TextRun({ text: cv.summary, size: typo.bodyHp, color: '1E293B', font })],
        })
      );
    }

    mainChildren.push(
      ...buildExperienceParagraphs(cv, accentHex, font, spacingScale, typo, headings),
      ...buildEducationParagraphs(cv, accentHex, font, spacingScale, typo, headings),
      ...buildProjectsParagraphs(cv, accentHex, font, spacingScale, typo, headings),
      ...buildExtraSectionsParagraphs(meta.extraSections, accentHex, font, spacingScale, typo)
    );

    const sidebarWidth = isLetter ? 3880 : 3760;
    const mainWidth = isLetter ? 7520 : 7306;
    const totalTableWidth = sidebarWidth + mainWidth;

    const sidebarCell = new TableCell({
      width: { size: sidebarWidth, type: WidthType.DXA },
      verticalAlign: VerticalAlign.TOP,
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: sidebarBgHex },
      margins: { top: 260, bottom: 260, left: 220, right: 220 },
      children: sidebarChildren.length > 0 ? sidebarChildren : [new Paragraph('')],
    });

    const mainCell = new TableCell({
      width: { size: mainWidth, type: WidthType.DXA },
      verticalAlign: VerticalAlign.TOP,
      margins: { top: 260, bottom: 260, left: 260, right: 200 },
      children: mainChildren.length > 0 ? mainChildren : [new Paragraph('')],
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
              margin: { top: 420, bottom: 420, left: 420, right: 420 },
            },
          },
          children: [table],
        },
      ],
    });
  }

  // TOP BANNER OR SINGLE COLUMN LAYOUT
  const children: (Paragraph | Table)[] = [];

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
              margins: { top: 240, bottom: 240, left: 280, right: 280 },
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
    children.push(bannerTable);
    children.push(new Paragraph({ spacing: { after: sc(60, spacingScale) }, children: [] }));
  } else {
    children.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        keepNext: true,
        spacing: { after: sc(60, spacingScale) },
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
        spacing: { after: sc(90, spacingScale) },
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
    if (contacts.length > 0) {
      children.push(
        new Paragraph({
          spacing: { after: sc(160, spacingScale) },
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
              text: contacts.join('  •  '),
              size: typo.metaHp,
              color: '475569',
              font,
            }),
          ],
        })
      );
    }
  }

  if (cv.summary) {
    children.push(
      buildSectionHeading(
        headings.summary,
        accentHex,
        accentHex,
        font,
        typo.headingHp,
        spacingScale
      )
    );
    children.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(120, spacingScale), line: typo.lineSpacing },
        children: [new TextRun({ text: cv.summary, size: typo.bodyHp, color: '1E293B', font })],
      })
    );
  }

  children.push(
    ...buildExperienceParagraphs(cv, accentHex, font, spacingScale, typo, headings),
    ...buildEducationParagraphs(cv, accentHex, font, spacingScale, typo, headings),
    ...buildProjectsParagraphs(cv, accentHex, font, spacingScale, typo, headings),
    ...buildMetaParagraphs(
      cv,
      font,
      accentHex,
      accentHex,
      '1E293B',
      spacingScale,
      typo,
      headings,
      formatMeta.hideSkillBars,
      false
    ),
    ...buildExtraSectionsParagraphs(meta.extraSections, accentHex, font, spacingScale, typo)
  );

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: pageSizeDxa,
            margin: { top: 680, bottom: 680, left: 720, right: 720 },
          },
        },
        children,
      },
    ],
  });
}
