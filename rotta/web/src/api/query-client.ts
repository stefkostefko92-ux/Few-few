import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError } from './client';

/** Модулът е изключен (SPEC инв. 102), напр. от друга сесия: отговорът няма да се промени от само себе си. */
const isModuleOff = (e: unknown): boolean => e instanceof ApiError && e.code === 'MODULE_OFF';

/**
 * Клиентът на заявките. При `MODULE_OFF` списъкът с модулите се чете пак — страницата минава сама към картата
 * за включване вместо обща грешка (ревюто от 06.12.2026).
 */
export function createQueryClient(): QueryClient {
  const onError = (e: unknown): void => {
    if (isModuleOff(e)) void client.invalidateQueries({ queryKey: ['modules'] });
  };
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: true,
        // 401/403/404 и изключен модул не се повтарят — отговорът няма да се промени от само себе си.
        retry: (count, err) =>
          !(
            err instanceof ApiError &&
            ([401, 403, 404].includes(err.status) || isModuleOff(err))
          ) && count < 2,
      },
    },
  });
  return client;
}
