import { REGIMES, type Regime } from '@/api/invoices';
import { useI18n } from '@/i18n/I18n';
import { Button, IconButton } from '@/ui/Button';
import { SelectField, TextField } from '@/ui/Field';
import { emptyLine, lineProblems, type LineDraft } from './draft-model';
import { FuelLine } from './FuelLine';

/** Редовете на черновата; след опит за запис непълните полета казват какво липсва. */
export function LinesEditor({
  lines,
  onChange,
  showProblems,
}: {
  lines: LineDraft[];
  onChange: (next: LineDraft[]) => void;
  showProblems: boolean;
}) {
  const { t } = useI18n();
  const setLine = (key: string, patch: Partial<LineDraft>) =>
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  return (
    <>
      <ul className="flex flex-col gap-3">
        {lines.map((l) => {
          const p = showProblems ? lineProblems(l) : {};
          return (
            <li
              key={l.key}
              className="grid grid-cols-1 items-start gap-3 md:grid-cols-[1fr_96px_150px_220px_40px]"
            >
              <TextField
                label={t('invoice.line.description')}
                required
                maxLength={1000}
                value={l.description}
                error={p.description ? t(p.description) : null}
                onChange={(e) => setLine(l.key, { description: e.target.value })}
              />
              <TextField
                label={t('invoice.line.quantity')}
                required
                inputMode="numeric"
                maxLength={6}
                className="num"
                value={l.quantity}
                error={p.quantity ? t(p.quantity) : null}
                onChange={(e) => setLine(l.key, { quantity: e.target.value })}
              />
              <TextField
                label={t('invoice.line.price')}
                required
                inputMode="decimal"
                maxLength={14}
                className="num"
                value={l.price}
                error={p.price ? t(p.price) : null}
                onChange={(e) => setLine(l.key, { price: e.target.value })}
              />
              <SelectField
                label={t('invoice.line.regime')}
                value={l.regime}
                onChange={(e) => setLine(l.key, { regime: e.target.value as Regime })}
              >
                {REGIMES.map((r) => (
                  <option key={r} value={r}>
                    {t(`invoice.regime.${r}`)}
                  </option>
                ))}
              </SelectField>
              <IconButton
                icon="Delete"
                label={t('invoice.removeLine')}
                className={`md:mt-6 ${lines.length > 1 ? '' : 'invisible'}`}
                onClick={() => onChange(lines.filter((x) => x.key !== l.key))}
              />
              <FuelLine
                line={l}
                onClass={(fuelClass) => setLine(l.key, { fuelClass, fuel: null })}
              />
            </li>
          );
        })}
      </ul>
      <Button
        className="mt-4"
        icon="Add"
        onClick={() => onChange([...lines, emptyLine(lines[0]?.regime ?? 'IVA22')])}
      >
        {t('invoice.addLine')}
      </Button>
    </>
  );
}
