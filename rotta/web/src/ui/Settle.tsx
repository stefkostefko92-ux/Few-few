import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/I18n';

/**
 * Страница от няколко независими заявки (Impostazioni, Scadenze) се показва наведнъж, когато първите им
 * отговори дойдат: иначе всяка секция, която расте при данните си, бута тези под нея (CLS ≥ 0,1, SPEC инв. 75).
 * Децата се монтират скрити, за да тръгнат заявките им; таванът `maxMs` пази бавна заявка да не държи цялата
 * страница — след него тя се показва както е.
 */
export function Settle({ children, maxMs = 1500 }: { children: ReactNode; maxMs?: number }) {
  const { t } = useI18n();
  const client = useQueryClient();
  const fetching = useIsFetching();
  const [ready, setReady] = useState(false);
  // Брои се живо в ефекта: заявките на децата тръгват в техните ефекти, преди този (рендерът още вижда 0).
  useEffect(() => {
    if (!ready && client.isFetching() === 0) setReady(true);
  }, [client, fetching, ready]);
  useEffect(() => {
    const id = setTimeout(() => setReady(true), maxMs);
    return () => clearTimeout(id);
  }, [maxMs]);
  return (
    <>
      {!ready && (
        <p role="status" className="text-[14px] text-ink-3">
          {t('common.loading')}
        </p>
      )}
      <div hidden={!ready}>{children}</div>
    </>
  );
}
