import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, upload } from './client';

/** Логото и цветът на фирмата (SPEC инв. 62). */

export const Brand = z.object({
  name: z.string(),
  color: z
    .string()
    .regex(/^#[0-9A-F]{6}$/)
    .nullable(),
  logo: z.object({ sha256: z.string(), updatedAt: z.string() }).nullable(),
});
export type Brand = z.infer<typeof Brand>;
const BrandAnswer = z.object({ brand: Brand });

const KEY = ['brand'] as const;

export const useBrand = (enabled = true) =>
  useQuery({
    queryKey: KEY,
    queryFn: () => api('GET', '/brand', BrandAnswer).then((r) => r.brand),
    enabled,
    staleTime: 5 * 60_000,
  });

/** Адресът на логото: SHA-256 в адреса сменя кеша, когато логото се смени. */
export const logoUrl = (b: Brand): string | null =>
  b.logo ? `/api/v1/brand/logo?v=${b.logo.sha256.slice(0, 16)}` : null;

function useBrandChange<V>(fn: (v: V) => Promise<{ brand: Brand }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => qc.setQueryData(KEY, r.brand),
  });
}

export const useSetBrandColor = () =>
  useBrandChange((color: string | null) => api('PUT', '/brand', BrandAnswer, { color }));

export const useUploadLogo = () =>
  useBrandChange((file: Blob) => upload('/brand/logo', file, BrandAnswer, 'PUT'));

export const useRemoveLogo = () => useBrandChange(() => api('DELETE', '/brand/logo', BrandAnswer));
