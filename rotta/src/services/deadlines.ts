import type { DeadlineKind, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { daysBetween, needsReminder, romeDate, type Stage } from '../domain/deadlines.js';
import type { SendMail } from '../mail/send.js';

/**
 * Напомнянето за сроковете (SPEC инв. 68): едно писмо на фирма с всичко, което стига праг (30, 7, 0 дни), до
 * собственика, администраторите и мениджърите. Праговете се отбелязват само ако писмото е тръгнало.
 */

export const KIND_IT: Record<DeadlineKind, string> = {
  REVISIONE: 'Revisione',
  ASSICURAZIONE: 'Assicurazione',
  BOLLO: 'Bollo',
  TACHIGRAFO_REVISIONE: 'Revisione del tachigrafo',
  TACHIGRAFO_SCARICO_VEICOLO: 'Scarico dati del tachigrafo (veicolo)',
  ATP: 'Attestato ATP',
  ADR_VEICOLO: 'Certificato ADR del veicolo',
  PATENTE: 'Patente',
  CQC: 'CQC',
  CARTA_TACHIGRAFICA: 'Carta tachigrafica',
  TACHIGRAFO_SCARICO_CARTA: 'Scarico dati della carta tachigrafica',
  ADR_AUTISTA: 'Patentino ADR',
  VISITA_MEDICA: 'Visita medica',
  ALTRO: 'Altra scadenza',
};

const fmt = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export async function remindDeadlines(
  deps: { db: PrismaClient; send: SendMail; logger?: Logger },
  now = new Date(),
): Promise<number> {
  const today = romeDate(now);
  const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000);
  const rows = await deps.db.deadline.findMany({
    where: { dueOn: { lte: horizon }, OR: [{ remindedStage: null }, { remindedStage: { gt: 0 } }] },
    orderBy: { dueOn: 'asc' },
    include: {
      vehicle: { select: { plate: true, active: true } },
      trailer: { select: { plate: true, active: true } },
      driver: { select: { firstName: true, lastName: true, active: true } },
      company: { select: { name: true } },
    },
  });
  const byCompany = new Map<
    string,
    { name: string; items: { id: string; stage: Stage; line: string }[] }
  >();
  for (const d of rows) {
    const subject = d.vehicle ?? d.trailer ?? d.driver;
    if (!subject?.active) continue;
    const due = d.dueOn.toISOString().slice(0, 10);
    const left = daysBetween(today, due);
    const stage = needsReminder(left, d.remindedStage);
    if (stage === null) continue;
    const who = d.vehicle
      ? `mezzo ${d.vehicle.plate}`
      : d.trailer
        ? `rimorchio ${d.trailer.plate}`
        : `autista ${d.driver!.firstName} ${d.driver!.lastName}`;
    const when =
      left < 0
        ? `scaduta il ${fmt(due)}`
        : left === 0
          ? 'scade oggi'
          : `scade il ${fmt(due)} (tra ${left} giorni)`;
    const line = `- ${KIND_IT[d.kind]}${d.label ? ` — ${d.label}` : ''}, ${who}: ${when}`;
    const group = byCompany.get(d.companyId) ?? { name: d.company.name, items: [] };
    group.items.push({ id: d.id, stage, line });
    byCompany.set(d.companyId, group);
  }
  let mailed = 0;
  for (const [companyId, g] of byCompany) {
    const people = await deps.db.membership.findMany({
      where: { companyId, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } },
      select: { user: { select: { email: true } } },
    });
    let ok = people.length > 0;
    for (const p of people) {
      const sent = await deps
        .send({
          to: p.user.email,
          subject: `Rotta — ${g.name}: ${g.items.length === 1 ? '1 scadenza' : `${g.items.length} scadenze`} da controllare`,
          idempotencyKey: `deadlines-${companyId}-${today}-${p.user.email}`,
          text: [
            'Buongiorno,',
            '',
            `queste scadenze di ${g.name} richiedono attenzione:`,
            '',
            ...g.items.map((i) => i.line),
            '',
            'Le trovi e le aggiorni in Rotta, alla pagina «Scadenze».',
            '',
            'Rotta — Carbon Stealth VCC',
          ].join('\n'),
        })
        .catch(() => false);
      ok = ok && sent;
    }
    if (!ok) {
      deps.logger?.warn(
        { companyId },
        'scadenze: l’email non è partita — si riprova al prossimo giro',
      );
      continue;
    }
    for (const i of g.items) {
      await deps.db.deadline.update({ where: { id: i.id }, data: { remindedStage: i.stage } });
    }
    mailed += 1;
  }
  return mailed;
}
