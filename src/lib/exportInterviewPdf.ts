import { jsPDF } from 'jspdf';
import type {
  InterviewEvaluationEntry,
  InterviewPracticalTips,
  InterviewQuestion,
} from '../types/cv';

function cleanPdfText(raw: string | undefined | null): string {
  if (!raw) return '';
  return String(raw)
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u0153/g, 'oe')
    .replace(/\u0152/g, 'OE')
    .replace(/\u20AC/g, 'EUR')
    .replace(/\u2022/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\r\n/g, '\n');
}

function sanitizeFileSlug(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'entretien'
  );
}

export function downloadInterviewPrepPdf(session: {
  cvTitle: string;
  jobTitle: string;
  pitch60s?: string;
  questions: InterviewQuestion[];
  questionsForRecruiter?: string[];
  practicalTips?: InterviewPracticalTips;
  evaluations?: Record<string, InterviewEvaluationEntry>;
}): void {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;
  const bottomMargin = 18;
  let y = 18;

  const midnight: [number, number, number] = [15, 23, 42];
  const gold: [number, number, number] = [201, 162, 77];
  const slate: [number, number, number] = [71, 85, 105];
  const darkText: [number, number, number] = [30, 41, 59];
  const softBg: [number, number, number] = [248, 250, 252];

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - bottomMargin) {
      pdf.addPage('a4', 'portrait');
      y = 18;
    }
  };

  const writeWrappedLines = (
    text: string,
    x: number,
    maxW: number,
    lineHeight: number,
    fontSize: number,
    style: 'normal' | 'bold' | 'italic' = 'normal',
    color: [number, number, number] = darkText
  ) => {
    const clean = cleanPdfText(text);
    if (!clean) return;
    pdf.setFont('helvetica', style);
    pdf.setFontSize(fontSize);
    pdf.setTextColor(...color);
    const lines = pdf.splitTextToSize(clean, maxW) as string[];
    for (const line of lines) {
      ensureSpace(lineHeight + 1);
      pdf.text(line, x, y);
      y += lineHeight;
    }
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(14);
    y += 3;
    pdf.setFillColor(...midnight);
    pdf.rect(marginX, y - 4.5, 2.5, 6, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.setTextColor(...midnight);
    pdf.text(cleanPdfText(title), marginX + 5.5, y);
    y += 3;
    pdf.setDrawColor(226, 232, 240);
    pdf.setLineWidth(0.3);
    pdf.line(marginX, y, pageW - marginX, y);
    y += 5;
  };

  // Top Header Banner
  pdf.setFillColor(...midnight);
  pdf.rect(0, 0, pageW, 34, 'F');
  pdf.setFillColor(...gold);
  pdf.rect(0, 34, pageW, 1.2, 'F');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(255, 255, 255);
  pdf.text('FICHE DE PREPARATION A L ENTRETIEN', marginX, 13);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(226, 232, 240);
  const jobLine = cleanPdfText(`Poste cible : ${session.jobTitle}`);
  const cvLine = cleanPdfText(`CV utilise : ${session.cvTitle}`);
  pdf.text(pdf.splitTextToSize(jobLine, contentW)[0] || jobLine, marginX, 21);
  pdf.text(pdf.splitTextToSize(cvLine, contentW)[0] || cvLine, marginX, 27);

  y = 44;

  // Pitch 60 seconds
  if (session.pitch60s && session.pitch60s.trim()) {
    drawSectionHeading('Presentation de soi en 60 secondes');
    const pitchLines = pdf.splitTextToSize(cleanPdfText(session.pitch60s), contentW - 8) as string[];
    const boxH = Math.max(14, pitchLines.length * 4.8 + 8);
    if (y + boxH <= pageH - bottomMargin) {
      pdf.setFillColor(...softBg);
      pdf.roundedRect(marginX, y - 3, contentW, boxH, 2, 2, 'F');
      y += 2;
      writeWrappedLines(session.pitch60s, marginX + 4, contentW - 8, 4.8, 9.5, 'normal', darkText);
      y += 4;
    } else {
      writeWrappedLines(session.pitch60s, marginX, contentW, 4.8, 9.5, 'normal', darkText);
      y += 3;
    }
  }

  // 10 Probable Questions
  drawSectionHeading(`Questions probables d entretien (${session.questions.length})`);

  session.questions.forEach((q, idx) => {
    ensureSpace(24);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10.5);
    pdf.setTextColor(...midnight);
    const qHeader = cleanPdfText(
      `Question ${idx + 1} [${q.category || 'Entretien'}] : ${q.question}`
    );
    const qLines = pdf.splitTextToSize(qHeader, contentW) as string[];
    for (const line of qLines) {
      ensureSpace(5.5);
      pdf.text(line, marginX, y);
      y += 5;
    }
    y += 1;

    if (q.whyAsked) {
      writeWrappedLines(
        `Pourquoi le recruteur la pose : ${q.whyAsked}`,
        marginX + 3,
        contentW - 3,
        4.4,
        9,
        'normal',
        slate
      );
      y += 1;
    }

    if (q.answerStructure) {
      const starPrefix = q.isBehavioral ? 'Structure recommandee (Methode STAR) : ' : 'Structure recommandee : ';
      writeWrappedLines(
        `${starPrefix}${q.answerStructure}`,
        marginX + 3,
        contentW - 3,
        4.4,
        9,
        'bold',
        [146, 110, 32]
      );
      y += 1;
    }

    writeWrappedLines(
      `Exemple de reponse (base sur votre CV) : ${q.sampleAnswer}`,
      marginX + 3,
      contentW - 3,
      4.5,
      9.2,
      'normal',
      darkText
    );
    y += 1;

    if (q.tip) {
      writeWrappedLines(
        `Conseil cle : ${q.tip}`,
        marginX + 3,
        contentW - 3,
        4.3,
        8.8,
        'italic',
        slate
      );
    }

    const qKey = (q.id || `q_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const evalEntry = session.evaluations?.[qKey];
    if (evalEntry) {
      y += 1.5;
      writeWrappedLines(
        `Votre entrainement evalue (${evalEntry.score}/10) : ${evalEntry.userAnswer}`,
        marginX + 3,
        contentW - 3,
        4.3,
        8.8,
        'normal',
        [15, 23, 42]
      );
      writeWrappedLines(
        `Retour coach : ${evalEntry.feedback}`,
        marginX + 3,
        contentW - 3,
        4.3,
        8.8,
        'italic',
        slate
      );
      writeWrappedLines(
        `Version amelioree : ${evalEntry.improvedAnswer}`,
        marginX + 3,
        contentW - 3,
        4.3,
        8.8,
        'normal',
        [22, 101, 52]
      );
    }

    y += 4;
  });

  // 5 Questions for Recruiter
  if (session.questionsForRecruiter && session.questionsForRecruiter.length > 0) {
    drawSectionHeading('Questions pertinentes a poser au recruteur');
    session.questionsForRecruiter.forEach((rq, idx) => {
      writeWrappedLines(
        `${idx + 1}. ${rq}`,
        marginX + 2,
        contentW - 2,
        4.6,
        9.3,
        'normal',
        darkText
      );
      y += 1;
    });
    y += 2;
  }

  // Practical Tips
  if (session.practicalTips) {
    const sections: { label: string; items?: string[] }[] = [
      { label: 'Preparation avant le rendez-vous', items: session.practicalTips.preparation },
      { label: 'Ponctualite et organisation', items: session.practicalTips.punctuality },
      { label: 'Tenue vestimentaire', items: session.practicalTips.attire },
      { label: 'Attitude et communication', items: session.practicalTips.attitude },
    ].filter((s) => Array.isArray(s.items) && s.items.length > 0);

    if (sections.length > 0) {
      drawSectionHeading('Conseils pratiques pour le jour de l entretien');
      sections.forEach((sec) => {
        ensureSpace(10);
        writeWrappedLines(sec.label, marginX + 2, contentW - 2, 4.5, 9.5, 'bold', midnight);
        sec.items?.forEach((item) => {
          writeWrappedLines(`- ${item}`, marginX + 5, contentW - 5, 4.4, 9, 'normal', darkText);
        });
        y += 1.5;
      });
    }
  }

  // Footer with page numbers and honest non-guarantee notice
  const totalPages = pdf.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(
      'Elite CV - Outil d aide a la preparation sans garantie d embauche.',
      marginX,
      pageH - 8
    );
    pdf.text(`Page ${p}/${totalPages}`, pageW - marginX - 16, pageH - 8);
  }

  const slug = sanitizeFileSlug(session.jobTitle || session.cvTitle);
  pdf.save(`fiche-preparation-entretien-${slug}.pdf`);
}
