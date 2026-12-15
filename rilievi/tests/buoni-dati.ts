// Shared data of the buono di lavoro unit tests (tests/buoni.test.ts, tests/buoni-firme.test.ts).
import assert from 'node:assert/strict';
import { parseBuono } from '../src/buoni/form.js';
import type { Firma } from '../src/interventi/firma.js';

export const firma = (seed: number): Firma => ({
  s: [[10 + seed, 20, 30 + seed, 40, 50, 60 + seed]],
});
export const json = (f: Firma) => JSON.stringify(f);

function ids() {
  let n = 0;
  return () => (n++).toString(16).padStart(8, '0');
}

export function parsed(body: Record<string, unknown>) {
  const result = parseBuono(body, ids());
  assert.ok(result.ok, JSON.stringify(!result.ok && result.errors));
  return result;
}

export function errors(body: Record<string, unknown>) {
  const result = parseBuono(body, ids());
  assert.ok(!result.ok, 'expected errors');
  return result.errors;
}

export const FULL = {
  numero: 'B-2026/118',
  committente: 'Condominio Via Roma 1',
  indirizzo: 'Via Roma 1, Milano',
  matricola: 'MI 123/45',
  riferimento: 'Ordine 4512',
  responsabile: 'Mario Rossi',
  inizioPrevisto: '2026-11-16',
  finePrevista: '2026-11-27',
  'lav-0-id': 'aaaaaaaa',
  'lav-0-parte': 'quadro',
  'lav-0-descrizione': 'Smontaggio del quadro esistente',
  'lav-0-stato': 'fatto',
  'lav-0-data': '2026-11-16',
  'lav-2-descrizione': 'Montaggio del quadro nuovo',
  'mat-0-descrizione': 'Quadro di manovra VVVF',
  'mat-0-quantita': '1',
  'mat-0-fornitore': 'Fornitore Uno',
  'mat-3-descrizione': 'Cavo flessibile 24 poli',
  'ver-paracadute-esito': 'negativo',
  'ver-paracadute-data': '2026-11-20',
  pos: 'si',
  sicurezza: 'Area delimitata al piano terra',
  interruzioni: 'Fermo il 20/11 per mancanza materiale',
  inizioLavori: '2026-11-16',
  inizioOra: '08:00',
  fineLavori: '2026-11-27',
  fineOra: '17:30',
  tecnici: 'Bianchi, Verdi',
  note: 'Chiavi dal portiere',
};
