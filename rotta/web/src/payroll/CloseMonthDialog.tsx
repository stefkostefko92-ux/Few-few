import { useState, type FormEvent } from 'react';
import type { GridRow } from '@/api/payroll';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Notice } from '@/ui/Page';

/**
 * Затварянето на месеца (SPEC инв. 91): снимката после не се променя, затова човек потвърждава изрично, че е
 * прегледал часовете и сигналите — сигналите са само ориентировъчни и сами не спират нищо (чл. 1-bis D.Lgs. 152/1997).
 */
export function CloseMonthDialog({
  open,
  title,
  rows,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  /** Служителите с отворен месец — само те се затварят. */
  rows: GridRow[];
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [checked, setChecked] = useState(false);
  const warnings = rows.reduce(
    (n, r) => n + r.warnings.length + r.days.reduce((m, d) => m + d.warnings, 0),
    0,
  );
  const close = () => {
    setChecked(false);
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (checked) onConfirm();
  };
  return (
    <Dialog open={open} title={title} onClose={close} closeLabel={t('common.close')}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-ink-2">{t('pay.closeText')}</p>
        {warnings > 0 && <Notice tone="error">{t('pay.closeWarn', { n: warnings })}</Notice>}
        <label className="flex items-start gap-2 text-[14px]">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
          />
          {t('pay.closeAck')}
        </label>
        {error && <Notice tone="error">{error}</Notice>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" icon="Lock" disabled={!checked || busy}>
            {t('pay.close')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
