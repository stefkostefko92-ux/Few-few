import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, upload } from './client';
import { keys, OkAnswer } from './queries';
import { ExportStatus, ProfileAnswer } from './schemas';

/** Хората в офиса, правилата за GPS и износът на данните (Impostazioni). */

export function useMemberActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: keys.members });
  return {
    add: useMutation({
      mutationFn: (v: { email: string; name: string; role: string; password?: string }) =>
        api('POST', '/members', z.object({ id: z.string() }), v),
      onSuccess: done,
    }),
    role: useMutation({
      mutationFn: (v: { id: string; role: string }) =>
        api('PATCH', `/members/${v.id}`, OkAnswer, { role: v.role }),
      onSettled: done,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api('DELETE', `/members/${id}`, OkAnswer),
      onSuccess: done,
    }),
  };
}

export const useUploadLegalDoc = () =>
  useMutation({
    mutationFn: (file: Blob) =>
      upload('/compliance-profile/document', file, z.object({ id: z.string() })),
  });

export function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    // Тайната (временна парола, парола, TOTP) не остава в кеша на заявките.
    gcTime: 0,
    mutationFn: (body: Record<string, unknown>) =>
      api('PUT', '/compliance-profile', ProfileAnswer, body),
    // /me носи дали GPS е включен и кой вижда позициите (SPEC инв. 80).
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.profile }),
        qc.invalidateQueries({ queryKey: ['me'] }),
      ]),
  });
}

export const useStartExport = () =>
  useMutation({ mutationFn: () => api('POST', '/exports', ExportStatus) });

export const useExportStatus = (id: string | null) =>
  useQuery({
    queryKey: ['export', id],
    queryFn: () => api('GET', `/exports/${id}`, ExportStatus),
    enabled: id !== null,
    // Докато се подготвя — на 3 с; токенът за сваляне идва веднъж и се пази в кеша.
    refetchInterval: (q) =>
      q.state.data && ['QUEUED', 'RUNNING'].includes(q.state.data.status) ? 3000 : false,
    staleTime: Infinity,
    gcTime: 0,
  });
