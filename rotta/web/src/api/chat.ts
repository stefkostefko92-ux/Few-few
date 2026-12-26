import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { ChatList, ChatThread } from './schemas';

/** Чатът с шофьорите (SPEC инв. 52). */

export const useChats = (enabled = true) =>
  useQuery({
    queryKey: ['chats'],
    queryFn: () => api('GET', '/chats', ChatList).then((r) => r.chats),
    enabled,
  });

export const useChat = (driverId: string | null) =>
  useQuery({
    queryKey: ['chat', driverId],
    queryFn: () => api('GET', `/chats/${driverId}`, ChatThread).then((r) => r.messages),
    enabled: driverId !== null,
  });

export function useSendChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { driverId: string; body: string }) =>
      api('POST', `/chats/${v.driverId}`, z.object({ message: z.object({ id: z.string() }) }), {
        body: v.body,
      }),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ['chat', v.driverId] });
      void qc.invalidateQueries({ queryKey: ['chats'] });
    },
  });
}
