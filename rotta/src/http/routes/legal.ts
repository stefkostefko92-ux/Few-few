import { Router } from 'express';
import { CONTRACT_VERSION, contractDocument, type ContractKind } from '../../contract/document.js';
import { contractPdf } from '../../contract/pdf.js';

/**
 * Общите текстове за онлайн приемането (SPEC инв. 67): условията и договорът по чл. 28, без данни на клиент,
 * публични и само в текущата версия. Правят се веднъж на процес.
 */
const DOCS: Record<string, { kind: ContractKind; title: string }> = {
  [`condizioni-abbonamento-${CONTRACT_VERSION}.pdf`]: {
    kind: 'conditions',
    title: 'Rotta — Condizioni di abbonamento',
  },
  [`accordo-art28-${CONTRACT_VERSION}.pdf`]: {
    kind: 'dpa',
    title: 'Rotta — Accordo sul trattamento dei dati (art. 28 GDPR)',
  },
};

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
    const doc = typeof name === 'string' ? DOCS[name] : undefined;
    if (!doc || typeof name !== 'string') {
      res.status(404).json({ error: 'NOT_FOUND' });
      return;
    }
    let pdf = cache.get(name);
    if (!pdf) {
      pdf = contractPdf(
        contractDocument({ kind: doc.kind, party: null, date: new Date() }),
        doc.title,
      );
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
