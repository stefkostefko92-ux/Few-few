import PDFDocument from 'pdfkit';
import { BRAND } from '../brand.js';
import { COMPANY } from '../company.js';
import { DEFAULT_PDF_STYLE, resolvePdfStyle } from '../documents/pdf-style.js';
import { SOFTWARE_VERSION } from '../version.js';

/**
 * Образците за проверката на фирмата (SPEC 102; текстовете — Правният Разбирач, 28.11.2026): декларация
 * от представителя, пълномощно към човек и пълномощно към кантора (чл. 113, ал. 7 ЗДДС). На български
 * (документите са на български), без ЕГН, с кода на проверката — видим на листа и в метаданните на PDF-а
 * (Keywords), за да се намери в подписаната част при КЕП (SPEC 104; Разбивача, Б1).
 */
export type TemplateKind = 'deklaratsiya' | 'palnomoshtno' | 'palnomoshtno-kantora';
export const TEMPLATE_KINDS: readonly TemplateKind[] = [
  'deklaratsiya',
  'palnomoshtno',
  'palnomoshtno-kantora',
];

export type TemplateData = {
  legalName: string;
  eik: string | null;
  address: string;
  code: string;
  applicantName: string;
  applicantEmail: string;
  /** Кантората — за пълномощното към нея. */
  firm: { legalName: string; eik: string | null; address: string } | null;
  policyUrl: string;
};

const BLANK = '…………………………………………………';
const SHORT = '…………………………';

function body(kind: TemplateKind, d: TemplateData): { title: string; paragraphs: string[] } {
  const company = `${d.legalName}${d.eik ? `, ЕИК ${d.eik}` : ''}, със седалище и адрес на управление ${d.address}`;
  if (kind === 'deklaratsiya') {
    return {
      title: 'ДЕКЛАРАЦИЯ',
      paragraphs: [
        `Долуподписаният/ата ${BLANK} (трите имена), в качеството си на ${SHORT} (управител, изпълнителен директор, прокурист, едноличен търговец или друго качество по вписването) на ${company}, вписан/а като представител в регистъра, в който е вписана фирмата (Търговския регистър и регистъра на ЮЛНЦ или регистър БУЛСТАТ),`,
        `ДЕКЛАРИРАМ, че профилът на ${d.legalName} във Фактурист (fakturist.eu) е създаден от мен или със съгласието ми и че ${d.applicantName}, с имейл ${d.applicantEmail}, има право да издава фактури, известия и други документи от името на ${d.legalName} чрез Фактурист.`,
        'Ако фирмата се представлява заедно от няколко лица, декларацията се подписва от всички.',
      ],
    };
  }
  const grantee =
    kind === 'palnomoshtno-kantora' && d.firm
      ? `${d.firm.legalName}${d.firm.eik ? `, ЕИК ${d.firm.eik}` : ''}, със седалище и адрес на управление ${d.firm.address},`
      : `${d.applicantName}, с имейл ${d.applicantEmail} в профила във Фактурист,`;
  const scope =
    kind === 'palnomoshtno-kantora'
      ? `да съставя и издава от името и за сметка на ${d.legalName} фактури, дебитни и кредитни известия и протоколи по ЗДДС чрез онлайн услугата Фактурист, на основание чл. 113, ал. 7 от ЗДДС.`
      : `да съставя и издава от името и за сметка на ${d.legalName} фактури, дебитни и кредитни известия и протоколи по ЗДДС чрез онлайн услугата Фактурист и да управлява профила на фирмата в нея.`;
  return {
    title: 'ПЪЛНОМОЩНО',
    paragraphs: [
      `${company}, представлявано от ${BLANK} (трите имена и качеството по вписването),`,
      `УПЪЛНОМОЩАВА ${grantee} ${scope}`,
      `Пълномощното важи до ${SHORT} / до писменото му оттегляне.`,
      'Ако фирмата се представлява заедно от няколко лица, пълномощното се подписва от всички.',
    ],
  };
}

export async function renderVerificationTemplate(
  kind: TemplateKind,
  data: TemplateData,
  options: { fontRoot: string },
): Promise<Buffer> {
  const style = resolvePdfStyle(DEFAULT_PDF_STYLE, null, options.fontRoot);
  const { title, paragraphs } = body(kind, data);
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 64, bottom: 64, left: 64, right: 64 },
    info: {
      Title: `${title} — ${data.legalName}`,
      Subject: `Проверка на фирма във Фактурист · ${data.code}`,
      Keywords: data.code,
      Author: COMPANY.nameBg,
      Creator: `${BRAND.nameLatin} ${SOFTWARE_VERSION}`,
      Producer: BRAND.nameLatin,
    },
  });
  doc.registerFont('sans', style.fonts.regular);
  doc.registerFont('bold', style.fonts.bold);
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const soft = '#44546a';
  doc
    .font('sans')
    .fontSize(9)
    .fillColor(soft)
    .text(
      'Образец за удобство. Можете да използвате и свой документ със същото съдържание и кода на проверката. Проверете в регистъра кой представлява фирмата и дали представителите действат заедно. Не прилагайте копие на лична карта и не попълвайте ЕГН. Образецът не е правен съвет.',
      left,
      48,
      { width },
    );
  doc.moveDown(2);
  doc.font('bold').fontSize(18).fillColor('#0c1929').text(title, { width, align: 'center' });
  doc.moveDown(0.4);
  doc
    .font('sans')
    .fontSize(10)
    .fillColor(soft)
    .text(`Код на проверката: ${data.code}`, { width, align: 'center' });
  doc.moveDown(1.6);
  doc.fillColor('#0c1929').fontSize(11.5);
  for (const paragraph of paragraphs) {
    doc.font('sans').text(paragraph, { width, lineGap: 3 });
    doc.moveDown(0.9);
  }
  doc.moveDown(1.5);
  doc.font('sans').fontSize(11).text(`Дата: ${SHORT}        Място: ${SHORT}`, { width });
  doc.moveDown(2);
  doc.text(`Подпис: ${BLANK}`, { width });
  doc.moveDown(0.3);
  doc
    .fontSize(9)
    .fillColor(soft)
    .text(
      'С квалифициран електронен подпис (КЕП) — подпишете този PDF; или разпечатайте, подпишете саморъчно и сканирайте.',
      { width },
    );
  doc
    .fontSize(8.5)
    .fillColor(soft)
    .text(
      `Данните в този документ се обработват от ${COMPANY.nameBg} за проверка на представителството: ${data.policyUrl}. Код на проверката: ${data.code}.`,
      left,
      doc.page.height - doc.page.margins.bottom - 24,
      { width },
    );
  doc.end();
  return done;
}
