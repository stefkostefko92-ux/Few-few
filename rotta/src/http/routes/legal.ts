import { Router } from 'express';
import { ARCHIVED_CONTRACTS } from '../../contract/archive/index.js';
import { CONTRACT_VERSION, contractDocument, type Block } from '../../contract/document.js';
import { contractPdf } from '../../contract/pdf.js';

/**
 * Общите текстове за онлайн приемането (SPEC инв. 67): условията и договорът по чл. 28, без данни на клиент,
 * публични. Текущата версия идва от кода, приетите по-стари — от замразения архив, на същия адрес. Правят се
 * веднъж на процес.
 */
const PUBLIC_KINDS = {
  conditions: { file: 'condizioni-abbonamento', title: 'Rotta — Condizioni di abbonamento' },
  dpa: { file: 'accordo-art28', title: 'Rotta — Accordo sul trattamento dei dati (art. 28 GDPR)' },
} as const;

interface PublicDoc {
  title: string;
  version: string;
  blocks: () => Block[];
}

const DOCS = new Map<string, PublicDoc>();
for (const kind of ['conditions', 'dpa'] as const) {
  const { file, title } = PUBLIC_KINDS[kind];
  DOCS.set(`${file}-${CONTRACT_VERSION}.pdf`, {
    title,
    version: CONTRACT_VERSION,
    blocks: () => contractDocument({ kind, party: null, date: new Date() }),
  });
  for (const [version, archived] of Object.entries(ARCHIVED_CONTRACTS)) {
    DOCS.set(`${file}-${version}.pdf`, { title, version, blocks: () => archived[kind] });
  }
}

export const builtInTerms = (publicUrl: string) => ({
  version: CONTRACT_VERSION,
  conditionsUrl: `${publicUrl}/legale/condizioni-abbonamento-${CONTRACT_VERSION}.pdf`,
  dpaUrl: `${publicUrl}/legale/accordo-art28-${CONTRACT_VERSION}.pdf`,
});

export function legalRoutes(): Router {
  const r = Router();
  const cache = new Map<string, Promise<Buffer>>();
  r.get('/legale/:file', async (req, res) => {
    const name = req.params.file;
    const doc = typeof name === 'string' ? DOCS.get(name) : undefined;
    if (!doc || typeof name !== 'string') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    let pdf = cache.get(name);
    if (!pdf) {
      pdf = contractPdf(doc.blocks(), doc.title, doc.version);
      cache.set(name, pdf);
    }
    const body = await pdf.catch((e: unknown) => {
      cache.delete(name);
      throw e;
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${name}"`);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(body);
  });
  return r;
}
