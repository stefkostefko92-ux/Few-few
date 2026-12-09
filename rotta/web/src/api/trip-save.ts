import type { PalletTerms, PalletType } from './cargo-schemas';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { keys } from './queries';

/** Записът на курса от редактора и местенето му в плана — отделени от queries.ts заради размера. */

const TripAnswer = z.object({ trip: z.object({ id: z.string() }) });

export interface StopInput {
  id?: string;
  seq: number;
  /** „Rientro in sede“ не е тук: управлява се с `returnToBase` на курса (SPEC инв. 89). */
  kind: 'PICKUP' | 'DELIVERY';
  customerId: string | null;
  name: string;
  address: string;
  city: string | null;
  postalCode: string | null;
  province: string | null;
  /** ISO 3166-1 alpha-2; влиза в адреса на CMR/eFTI. */
  country: string;
  requiredAt: string | null;
  windowFrom: string | null;
  windowTo: string | null;
  goodsDescription: string | null;
  packageCount: number | null;
  expectedCents: number | null;
  notes: string | null;
  consignorName: string | null;
  consignorAddress: string | null;
  consigneeName: string | null;
  packaging: string | null;
  marks: string | null;
  dangerousGoods: string | null;
  grossWeightGrams: number | null;
  /** SPEC инв. 86. */
  needs: string[];
  loadingDm: number | null;
  /** SPEC инв. 100. */
  palletType: PalletType | null;
  palletTypeName: string | null;
  palletCount: number | null;
  palletQuality: string | null;
  palletTerms: PalletTerms | null;
}

export interface TripInput {
  date: string;
  startMinute: number | null;
  reference: string | null;
  driverId: string | null;
  vehicleId: string | null;
  trailerId: string | null;
  notes: string | null;
  customerId: string | null;
  priceCents: number | null;
  /** „Rientro in sede“ накрая (SPEC инв. 89); `undefined` — без промяна. */
  returnToBase?: boolean;
}

/**
 * Курсът със спирките — винаги с една заявка и в една транзакция на сървъра (SPEC инв. 55): нов — POST, промяна
 * — PUT. Редът `seq` е позицията в целия списък, заедно с приключените спирки.
 */
export function useSaveTrip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      id?: string;
      trip: TripInput;
      stops: StopInput[];
      /** Commesse за новия курс — спирките им влизат след ръчните (SPEC инв. 84). */
      commessaIds?: string[];
    }): Promise<string> => {
      if (!v.id) {
        const created = await api('POST', '/trips', TripAnswer, {
          ...v.trip,
          stops: v.stops.map(({ id: _drop, ...s }) => s),
          ...(v.commessaIds?.length ? { commessaIds: v.commessaIds } : {}),
        });
        return created.trip.id;
      }
      await api('PUT', `/trips/${v.id}`, TripAnswer, { ...v.trip, stops: v.stops });
      return v.id;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['trips'] });
      void qc.invalidateQueries({ queryKey: ['commesse'] });
      void qc.invalidateQueries({ queryKey: keys.trip(id) });
    },
  });
}

/** Планирането: курсът сменя шофьора, деня или часа (SPEC инв. 85). */
export function useMoveTrip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      id: string;
      date?: string;
      driverId?: string | null;
      vehicleId?: string | null;
      startMinute?: number | null;
      status?: string;
    }) => {
      const { id, ...patch } = v;
      return api('PATCH', `/trips/${id}`, TripAnswer, patch);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['trips'] });
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['trip'] });
    },
  });
}
