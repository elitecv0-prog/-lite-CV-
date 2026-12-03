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

function fs(base: number, delta: number): number {
  return Math.max(16, base + delta);
}

function buildSectionHeading(
  title: string,
  colorHex: string,
  borderColorHex: string,
  font: string,
  size: number,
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
        size,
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
  fontDelta: number
): Paragraph[] {
  const out: Paragraph[] = [];
  const valid = (cv.experiences || []).filter(
    (e) => e.role || e.company || e.period || e.highlights?.some(Boolean)
  );
  if (valid.length === 0) return out;

  out.push(
    buildSectionHeading(
      'Expériences professionnelles',
      accentHex,
      accentHex,
      font,
      fs(21, fontDelta),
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
                  size: fs(22, fontDelta),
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
                  size: fs(21, fontDelta),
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
              text: [exp.period, exp.location].filter(Boolean).join(' · '),
              italics: true,
              size: fs(18, fontDelta),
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
          spacing: { after: sc(35, spacingScale) },
          children: [
            new TextRun({
              text: h,
              size: fs(20, fontDelta),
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
  fontDelta: number
): Paragraph[] {
  const out: Paragraph[] = [];
  const valid = (cv.education || []).filter(
    (ed) => ed.degree || ed.school || ed.period || ed.details
  );
  if (valid.length === 0) return out;

  out.push(
    buildSectionHeading('Formation', accentHex, accentHex, font, fs(21, fontDelta), spacingScale)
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
                  size: fs(21, fontDelta),
                  color: '0F172A',
                  font,
                }),
              ]
            : []),
          ...(edu.school
            ? [
                new TextRun({
                  text: edu.degree ? ` — ${edu.school}` : edu.school,
                  size: fs(20, fontDelta),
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
              text: [edu.period, edu.details].filter(Boolean).join(' · '),
              size: fs(18, fontDelta),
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
  fontDelta: number
): Paragraph[] {
  const out: Paragraph[] = [];
  const valid = (cv.projects || []).filter((p) => p.title || p.description || p.role);
  if (valid.length === 0) return out;

  out.push(
    buildSectionHeading(
      'Projets et réalisations',
      accentHex,
      accentHex,
      font,
      fs(21, fontDelta),
      spacingScale
    )
  );
  for (const proj of valid) {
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
                  size: fs(21, fontDelta),
                  color: '0F172A',
                  font,
                }),
              ]
            : []),
          ...(proj.role
            ? [
                new TextRun({
                  text: proj.title ? ` — ${proj.role}` : proj.role,
                  size: fs(20, fontDelta),
                  color: accentHex,
                  font,
                }),
              ]
            : []),
          ...(proj.period
            ? [new TextRun({ text: ` (${proj.period})`, size: fs(18, fontDelta), color: '64748B', font })]
            : []),
        ],
      })
    );
    if (proj.description) {
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(60, spacingScale) },
          children: [
            new TextRun({ text: proj.description, size: fs(19, fontDelta), color: '334155', font }),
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
  fontDelta: number
): Paragraph[] {
  const out: Paragraph[] = [];
  if (!extraSections || extraSections.length === 0) return out;
  for (const sec of extraSections) {
    const items = (sec.items || []).map((i) => i.trim()).filter(Boolean);
    if (!sec.title || items.length === 0) continue;
    out.push(
      buildSectionHeading(sec.title, accentHex, accentHex, font, fs(21, fontDelta), spacingScale)
    );
    for (const item of items) {
      out.push(
        new Paragraph({
          bullet: { level: 0 },
          keepLines: true,
          spacing: { after: sc(35, spacingScale) },
          children: [new TextRun({ text: item, size: fs(20, fontDelta), color: '334155', font })],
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
  fontDelta: number,
  asList = false
): Paragraph[] {
  const out: Paragraph[] = [];

  if (cv.skills && cv.skills.length > 0) {
    out.push(
      buildSectionHeading('Compétences', headingHex, borderHex, font, fs(19, fontDelta), spacingScale)
    );
    if (asList) {
      for (const s of cv.skills) {
        out.push(
          new Paragraph({
            keepLines: true,
            spacing: { after: sc(40, spacingScale) },
            children: [new TextRun({ text: `• ${s}`, size: fs(19, fontDelta), color: bodyHex, font })],
          })
        );
      }
    } else {
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(90, spacingScale) },
          children: [
            new TextRun({
              text: cv.skills.join('  •  '),
              size: fs(19, fontDelta),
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
      buildSectionHeading('Langues', headingHex, borderHex, font, fs(19, fontDelta), spacingScale)
    );
    const gaugeColor = bodyHex === 'F1F5F9' ? 'E2E8F0' : headingHex;
    for (const rawLang of cv.languages) {
      const { display, dots, hasLevel } = formatLanguageDisplayLabel(rawLang);
      const sepIdx = display.indexOf(' — ');
      const langName = sepIdx >= 0 ? display.slice(0, sepIdx) : display;
      const langLevel = sepIdx >= 0 ? display.slice(sepIdx) : '';
      const dotBar = hasLevel ? `  ${'●'.repeat(dots)}${'○'.repeat(5 - dots)}` : '';

      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(35, spacingScale) },
          children: [
            new TextRun({ text: '• ', size: fs(19, fontDelta), color: bodyHex, font }),
            new TextRun({ text: langName, bold: true, size: fs(19, fontDelta), color: bodyHex, font }),
            ...(langLevel
              ? [new TextRun({ text: langLevel, size: fs(19, fontDelta), color: bodyHex, font })]
              : []),
            ...(dotBar
              ? [new TextRun({ text: dotBar, size: fs(16, fontDelta), color: gaugeColor, font })]
              : []),
          ],
        })
      );
    }
  }

  if (cv.qualities && cv.qualities.length > 0) {
    out.push(
      buildSectionHeading('Qualités', headingHex, borderHex, font, fs(19, fontDelta), spacingScale)
    );
    out.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(80, spacingScale) },
        children: [
          new TextRun({
            text: cv.qualities.join('  •  '),
            size: fs(19, fontDelta),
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
        'Certifications',
        headingHex,
        borderHex,
        font,
        fs(19, fontDelta),
        spacingScale
      )
    );
    for (const cert of cv.certifications) {
      out.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(35, spacingScale) },
          children: [new TextRun({ text: `• ${cert}`, size: fs(19, fontDelta), color: bodyHex, font })],
        })
      );
    }
  }

  if (cv.interests && cv.interests.length > 0) {
    out.push(
      buildSectionHeading(
        "Centres d'intérêt",
        headingHex,
        borderHex,
        font,
        fs(19, fontDelta),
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
            size: fs(19, fontDelta),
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

  const density = computeCvDensity(cv);
  const spacingScale = density.docxScale;
  const fontDelta = density.docxFontDelta;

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
              size: fs(32, fontDelta),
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
              size: fs(21, fontDelta),
              color: sbBodyHex,
              font,
            }),
          ],
        })
      );

      if (contacts.length > 0) {
        sidebarChildren.push(
          buildSectionHeading(
            'Coordonnées',
            sbHeadingHex,
            sbBorderHex,
            font,
            fs(19, fontDelta),
            spacingScale
          )
        );
        for (const c of contacts) {
          sidebarChildren.push(
            new Paragraph({
              spacing: { after: sc(40, spacingScale) },
              children: [new TextRun({ text: c, size: fs(18, fontDelta), color: sbBodyHex, font })],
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
        fontDelta,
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
              size: fs(36, fontDelta),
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
              size: fs(23, fontDelta),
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
                size: fs(19, fontDelta),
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
          'Profil professionnel',
          accentHex,
          accentHex,
          font,
          fs(21, fontDelta),
          spacingScale
        )
      );
      mainChildren.push(
        new Paragraph({
          keepLines: true,
          spacing: { after: sc(120, spacingScale) },
          children: [new TextRun({ text: cv.summary, size: fs(20, fontDelta), color: '1E293B', font })],
        })
      );
    }

    mainChildren.push(
      ...buildExperienceParagraphs(cv, accentHex, font, spacingScale, fontDelta),
      ...buildEducationParagraphs(cv, accentHex, font, spacingScale, fontDelta),
      ...buildProjectsParagraphs(cv, accentHex, font, spacingScale, fontDelta),
      ...buildExtraSectionsParagraphs(meta.extraSections, accentHex, font, spacingScale, fontDelta)
    );

    const sidebarCell = new TableCell({
      width: { size: 3760, type: WidthType.DXA },
      verticalAlign: VerticalAlign.TOP,
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: sidebarBgHex },
      margins: { top: 260, bottom: 260, left: 220, right: 220 },
      children: sidebarChildren.length > 0 ? sidebarChildren : [new Paragraph('')],
    });

    const mainCell = new TableCell({
      width: { size: 7306, type: WidthType.DXA },
      verticalAlign: VerticalAlign.TOP,
      margins: { top: 260, bottom: 260, left: 260, right: 200 },
      children: mainChildren.length > 0 ? mainChildren : [new Paragraph('')],
    });

    const table = new Table({
      width: { size: 11066, type: WidthType.DXA },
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
              size: { width: 11906, height: 16838 },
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
    const bannerTable = new Table({
      width: { size: 10466, type: WidthType.DXA },
      borders: NO_BORDERS,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 10466, type: WidthType.DXA },
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: bannerBg },
              margins: { top: 240, bottom: 240, left: 280, right: 280 },
              children: [
                new Paragraph({
                  spacing: { after: 50 },
                  children: [
                    new TextRun({
                      text: cv.fullName || '',
                      bold: true,
                      size: fs(38, fontDelta),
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
                      size: fs(23, fontDelta),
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
                            size: fs(19, fontDelta),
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
            size: fs(40, fontDelta),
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
            size: fs(24, fontDelta),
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
              size: fs(20, fontDelta),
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
        'Profil professionnel',
        accentHex,
        accentHex,
        font,
        fs(21, fontDelta),
        spacingScale
      )
    );
    children.push(
      new Paragraph({
        keepLines: true,
        spacing: { after: sc(120, spacingScale) },
        children: [new TextRun({ text: cv.summary, size: fs(20, fontDelta), color: '1E293B', font })],
      })
    );
  }

  children.push(
    ...buildExperienceParagraphs(cv, accentHex, font, spacingScale, fontDelta),
    ...buildEducationParagraphs(cv, accentHex, font, spacingScale, fontDelta),
    ...buildProjectsParagraphs(cv, accentHex, font, spacingScale, fontDelta),
    ...buildMetaParagraphs(cv, font, accentHex, accentHex, '1E293B', spacingScale, fontDelta, false),
    ...buildExtraSectionsParagraphs(meta.extraSections, accentHex, font, spacingScale, fontDelta)
  );

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 680, bottom: 680, left: 720, right: 720 },
          },
        },
        children,
      },
    ],
  });
}
