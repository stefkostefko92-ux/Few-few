import type { DeadlineKind, PrismaClient } from '@prisma/client';
import type { Logger } from 'pino';
import { daysBetween, needsReminder, romeDate, type Stage } from '../domain/deadlines.js';
import { kmLeftOf, needsKmReminder, type KmStage } from '../domain/maintenance.js';
import type { SendMail } from '../mail/send.js';

/**
 * Напомнянето за сроковете (SPEC инв. 68): едно писмо на фирма с всичко, което стига праг (30, 7, 0 дни; по
 * километри 1000 и 0 — инв. 94), до собственика, администраторите и мениджърите. Праговете се отбелязват само ако
 * писмото е тръгнало.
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
  TAGLIANDO: 'Tagliando',
  ALTRO: 'Altra scadenza',
};

const fmt = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};
const km = (n: number) => new Intl.NumberFormat('it-IT').format(n);

/** „mancano 800 km (scadenza a 212.400 km)“ / „raggiunti 212.400 km“ / „superati di 50 km (…)“. */
function kmText(left: number, dueKm: number): string {
  if (left > 0) return `mancano ${km(left)} km (scadenza a ${km(dueKm)} km)`;
  if (left === 0) return `raggiunti ${km(dueKm)} km`;
  return `superati di ${km(-left)} km (scadenza a ${km(dueKm)} km)`;
}

export async function remindDeadlines(
  deps: { db: PrismaClient; send: SendMail; logger?: Logger },
  now = new Date(),
): Promise<number> {
  const today = romeDate(now);
  const horizon = new Date(Date.parse(`${today}T00:00:00Z`) + 30 * 86_400_000);
  const rows = await deps.db.deadline.findMany({
    where: {
      OR: [
        { dueOn: { lte: horizon }, OR: [{ remindedStage: null }, { remindedStage: { gt: 0 } }] },
        {
          dueKm: { not: null },
          OR: [{ remindedKmStage: null }, { remindedKmStage: { gt: 0 } }],
        },
      ],
    },
    orderBy: { dueOn: 'asc' },
    include: {
      vehicle: { select: { plate: true, active: true, odometerKm: true } },
      trailer: { select: { plate: true, active: true } },
      driver: { select: { firstName: true, lastName: true, active: true } },
      company: { select: { name: true } },
    },
  });
  const byCompany = new Map<
    string,
    {
      name: string;
      items: {
        id: string;
        stage: Stage | null;
        kmStage: KmStage | null;
        line: string;
        /** Прочетеното: записът е условен, за да не върне стар праг след „Fatto“ или промяна. */
        dueOn: Date;
        dueKm: number | null;
      }[];
    }
  >();
  for (const d of rows) {
    const subject = d.vehicle ?? d.trailer ?? d.driver;
    if (!subject?.active) continue;
    const due = d.dueOn.toISOString().slice(0, 10);
    const left = daysBetween(today, due);
    const stage = needsReminder(left, d.remindedStage);
    const kmLeft = kmLeftOf(d.dueKm, d.vehicle?.odometerKm ?? null);
    const kmStage = kmLeft === null ? null : needsKmReminder(kmLeft, d.remindedKmStage);
    if (stage === null && kmStage === null) continue;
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
    const parts = [
      ...(stage !== null ? [when] : []),
      ...(kmStage !== null && kmLeft !== null && d.dueKm !== null ? [kmText(kmLeft, d.dueKm)] : []),
    ];
    const line = `- ${KIND_IT[d.kind]}${d.label ? ` — ${d.label}` : ''}, ${who}: ${parts.join('; ')}`;
    const group = byCompany.get(d.companyId) ?? { name: d.company.name, items: [] };
    group.items.push({ id: d.id, stage, kmStage, line, dueOn: d.dueOn, dueKm: d.dueKm });
    byCompany.set(d.companyId, group);
  }
  let mailed = 0;
  for (const [companyId, g] of byCompany) {
    const people = await deps.db.membership.findMany({
      where: { companyId, role: { in: ['OWNER', 'ADMIN', 'MANAGER'] } },
      select: { user: { select: { email: true } } },
    });
    // Прагът се записва, щом поне един получател е приел писмото: един отхвърлен адрес не бива да праща същото
    // писмо на останалите на всеки час. Неприетите се записват в дневника (без адреса).
    let delivered = 0;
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
      if (sent) delivered += 1;
    }
    if (delivered < people.length) {
      deps.logger?.warn(
        { companyId, failed: people.length - delivered },
        delivered
          ? 'scadenze: alcuni indirizzi non hanno accettato l’email'
          : 'scadenze: l’email non è partita — si riprova al prossimo giro',
      );
    }
    if (!delivered) continue;
    for (const i of g.items) {
      // Срокът сменен, докато писмото тръгваше: новият праг си има свои напомняния — нищо не се записва.
      await deps.db.deadline.updateMany({
        where: { id: i.id, dueOn: i.dueOn, dueKm: i.dueKm },
        data: {
          ...(i.stage !== null ? { remindedStage: i.stage } : {}),
          ...(i.kmStage !== null ? { remindedKmStage: i.kmStage } : {}),
        },
      });
    }
    mailed += 1;
  }
  return mailed;
}
