import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Данните на превозвача за документите (SPEC инв. 70). */
const text = z.string().nullable();
export const CompanyProfile = z.object({
  name: z.string(),
  vatNumber: text,
  legalName: text,
  taxCode: text,
  address: text,
  postalCode: text,
  city: text,
  province: text,
  country: z.string(),
  phone: text,
  email: text,
  pec: text,
  alboNumber: text,
  iban: text,
  reaOffice: text,
  reaNumber: text,
});
export type CompanyProfile = z.infer<typeof CompanyProfile>;
export type ProfileInput = Omit<CompanyProfile, 'name' | 'vatNumber'>;

const KEY = ['company-profile'] as const;
const Answer = z.object({ profile: CompanyProfile });

export const useCompanyProfile = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => api('GET', '/company-profile', Answer).then((r) => r.profile),
  });

export function useSaveCompanyProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: ProfileInput) =>
      api('PUT', '/company-profile', Answer, b).then((r) => r.profile),
    onSuccess: (p) => qc.setQueryData(KEY, p),
  });
}

/** Адресите на документите — свалят се направо от сървъра (бисквитката е httpOnly). */
export const consignmentPdfUrl = (stopId: string) => `/api/v1/stops/${stopId}/consignment.pdf`;
export const consignmentsJsonUrl = (tripId: string) => `/api/v1/trips/${tripId}/consignments.json`;
