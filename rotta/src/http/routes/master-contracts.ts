import { Router } from 'express';
import { z } from 'zod';
import { CONTRACT_VERSION, contractDocument, ContractParty } from '../../contract/document.js';
import { contractPdf } from '../../contract/pdf.js';
import { audit } from '../../services/audit.js';
import { notFound, parse } from '../errors.js';
import { officeOf, requirePlatformAdmin } from '../guards.js';
import { nowOf, type AppDeps } from '../deps.js';

/**
 * Готовият договор (SPEC инв. 67): нашите данни (Carbon Stealth VCC) са вътре, мастърът попълва само клиента и
 * сваля PDF за подпис. С `companyId` данните се пазят при фирмата за следващия път; одитът носи само версията.
 */
const Body = z.strictObject({ companyId: z.uuid().optional(), party: ContractParty });

/** Име на файл без кавички, наклонени черти и диакритика. */
const fileName = (name: string): string =>
  `Contratto-Rotta-${
    name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, ' ')
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/-+/g, '-')
      .slice(0, 60) || 'Cliente'
  }.pdf`;

export function masterContractRoutes(deps: AppDeps): Router {
  const r = Router();
  r.use('/master/contracts', requirePlatformAdmin);

  r.post('/master/contracts', async (req, res) => {
    const { companyId, party } = parse(Body, req.body);
    const o = officeOf(res);
    if (companyId) {
      const found = await deps.db.company.findUnique({
        where: { id: companyId },
        select: { id: true },
      });
      if (!found) throw notFound();
    }
    const pdf = await contractPdf(
      contractDocument({ kind: 'signed', party, date: nowOf(deps) }),
      `Contratto Rotta — ${party.ragioneSociale}`,
    );
    await deps.db.$transaction(async (tx) => {
      if (companyId)
        await tx.company.update({ where: { id: companyId }, data: { contractParty: party } });
      await audit(tx, {
        companyId: companyId ?? null,
        action: 'master.contract.generate',
        entity: 'Company',
        entityId: companyId ?? null,
        actorUserId: o.userId,
        meta: { version: CONTRACT_VERSION },
      });
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${fileName(party.ragioneSociale)}"`,
    );
    res.send(pdf);
  });

  return r;
}
