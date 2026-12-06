import { Router } from 'express';
import { z } from 'zod';
import type { ExciseReport } from '../../domain/excise.js';
import { csvCell } from '../../domain/margin.js';
import { loadExciseReport } from '../../services/excise.js';
import { moduleOn } from '../../services/modules.js';
import { parse } from '../errors.js';
import { companyOf, requireRole } from '../guards.js';
import type { AppDeps } from '../deps.js';

/**
 * Ориентировъчната справка за възстановяването на акциза върху дизела по тримесечие (SPEC инв. 103). Не е
 * декларация и не е данъчен съвет: Rotta не прави файла за ADM, нито F24.
 */

const Query = z.strictObject({
  year: z.coerce.number().int().min(2021).max(2100),
  quarter: z.coerce.number().int().min(1).max(4),
  format: z.enum(['json', 'csv']).optional(),
});

/** Същият текст като `ftx.ex.notice` в уеба (it); тук — за CSV и за клиентите на API. */
export const EXCISE_NOTICE =
  'Stima indicativa, non è una dichiarazione né un consiglio fiscale. La dichiarazione (sostitutiva, DPR 445/2000) si presenta all’ADM — per la compensazione solo tramite E.D.I. dal 1° ottobre 2026 — con i dati delle fatture elettroniche dei fornitori, che devono riportare la targa del mezzo. Requisiti dell’impresa e dei mezzi, titolo e periodo di possesso li verifica il consulente.';
const KM_NOTE =
  'Km stimati dalle letture dei viaggi; il dato da dichiarare è la differenza del contachilometri tra fine e inizio trimestre.';

/** Литри от милилитри: „1234,567“. */
const liters = (ml: number | null): string =>
  ml === null ? '' : `${Math.floor(ml / 1000)},${String(ml % 1000).padStart(3, '0')}`;

export function exciseCsv(r: ExciseReport): string {
  const head = [
    'Targa',
    'Euro',
    'Massa kg',
    'Litri gasolio (Italia)',
    'di cui paese non indicato',
    'Km trimestre (stimati)',
    'Litri entro il limite',
    'Stima rimborso',
    'Motivi',
    'Litri HVO in Italia (non stimati)',
    'Litri all’estero (gasolio e HVO)',
    'Altri prodotti',
  ].join(';');
  const lines = r.rows.map((x) =>
    [
      csvCell(x.plate),
      x.euroClass ?? '',
      x.massKg === null ? '' : String(x.massKg),
      liters(x.dieselMl),
      liters(x.unknownCountryMl),
      x.km === null ? '' : String(x.km),
      liters(x.cappedMl),
      csvCell(x.estimateCents),
      x.reasons.join(' '),
      liters(x.hvoMl),
      liters(x.foreignMl),
      liters(x.otherMl),
    ].join(';'),
  );
  return [
    csvCell(EXCISE_NOTICE),
    csvCell(KM_NOTE),
    `Periodo;${r.from};${r.to};Scadenza indicativa;${r.deadline}`,
    head,
    ...lines,
  ].join('\r\n');
}

export function exciseRoutes(deps: AppDeps): Router {
  const r = Router();
  r.get(
    '/excise/estimate',
    requireRole('MANAGER'),
    moduleOn(deps, 'FUEL_TOLL'),
    async (req, res) => {
      const q = parse(Query, req.query);
      const report = await loadExciseReport(deps.db, companyOf(res), q.year, q.quarter);
      if (q.format === 'csv') {
        res.setHeader('Cache-Control', 'private, no-store');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="accise-${q.year}-T${q.quarter}.csv"`,
        );
        res.type('text/csv; charset=utf-8').send(`﻿${exciseCsv(report)}\r\n`);
        return;
      }
      res.json({ ...report, notice: EXCISE_NOTICE });
    },
  );
  return r;
}
