import { useState } from 'react';
import { useAnonymizeVoucher } from '@/api/pallets';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Page';
import { palletError } from './labels';

/**
 * „Rendi anonimo“ на затворен ваучер (SPEC инв. 100; чл. 16–17 GDPR): само ADMIN+, с потвърждение. Сървърът
 * проверява пак ролята, състоянието и модула.
 */
export function AnonymizeVoucher({ id }: { id: string }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const anon = useAnonymizeVoucher(id);
  return (
    <>
      <Button small variant="ghost" onClick={() => setAsking(true)}>
        {t('pal.anon.act')}
      </Button>
      {asking && (
        <Dialog
          open
          title={t('pal.anon.title')}
          onClose={() => setAsking(false)}
          closeLabel={t('common.close')}
        >
          <div className="flex flex-col gap-4">
            <p className="text-[14px] text-ink-2">{t('pal.anon.ask')}</p>
            {anon.error && <Notice tone="error">{palletError(t, anon.error)}</Notice>}
            <div className="flex justify-end gap-2">
              <Button onClick={() => setAsking(false)}>{t('common.cancel')}</Button>
              <Button
                variant="danger"
                disabled={anon.isPending}
                onClick={() => anon.mutate(undefined, { onSuccess: () => setAsking(false) })}
              >
                {t('pal.confirm')}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
