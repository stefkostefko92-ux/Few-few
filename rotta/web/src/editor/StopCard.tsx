import type { Customer } from '@/api/schemas';
import { useI18n } from '@/i18n/I18n';
import { IconButton } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Segmented, SelectField, TextField } from '@/ui/Field';
import { Chip } from '@/ui/Page';
import type { DraftErrors, StopDraft } from './model';
import { NeedsField } from './NeedsField';
import { PalletFields } from './PalletFields';

/** Една спирка в редактора. Приключена от телефона — само за четене (SPEC инв. 11). */
export function StopCard({
  index,
  count,
  draft,
  errors,
  customers,
  onChange,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  draft: StopDraft;
  errors: DraftErrors;
  customers: Customer[];
  onChange: (d: StopDraft) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const set = <K extends keyof StopDraft>(k: K, v: StopDraft[K]) => onChange({ ...draft, [k]: v });
  const pickCustomer = (id: string) => {
    const c = customers.find((x) => x.id === id);
    onChange({
      ...draft,
      customerId: id,
      name: draft.name || c?.name || '',
      address: draft.address || c?.address || '',
    });
  };
  const disabled = draft.locked;
  return (
    <fieldset disabled={disabled} className="rounded-2xl border border-line bg-panel-2 p-4">
      <legend className="sr-only">{`${index + 1}. ${draft.name}`}</legend>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="num grid h-7 w-7 place-items-center rounded-full bg-road text-[13px] font-bold">
            {index + 1}
          </span>
          <Segmented
            label={t('editor.kind')}
            value={draft.kind}
            onChange={(v) => set('kind', v)}
            options={[
              { value: 'PICKUP', label: t('stop.kind.PICKUP') },
              { value: 'DELIVERY', label: t('stop.kind.DELIVERY') },
            ]}
          />
          {draft.commessa && <Chip tone="sky">{t('cm.badge', { code: draft.commessa })}</Chip>}
        </div>
        {!disabled && (
          <div className="flex items-center">
            <IconButton
              icon="ChevronLeft"
              label={t('editor.moveUp')}
              onClick={() => onMove(-1)}
              className={index === 0 ? 'invisible' : 'rotate-90'}
            />
            <IconButton
              icon="ChevronRight"
              label={t('editor.moveDown')}
              onClick={() => onMove(1)}
              className={index === count - 1 ? 'invisible' : 'rotate-90'}
            />
            {!draft.id && (
              <IconButton icon="Delete" label={t('editor.removeStop')} onClick={onRemove} />
            )}
          </div>
        )}
      </div>
      {disabled && <p className="mb-3 text-[13px] text-ink-3">{t('editor.lockedStop')}</p>}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
        <SelectField
          label={t('editor.customer')}
          className="md:col-span-2"
          value={draft.customerId}
          onChange={(e) => pickCustomer(e.target.value)}
        >
          <option value="">{t('common.none')}</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={t('editor.name')}
          className="md:col-span-4"
          required
          maxLength={200}
          autoComplete="off"
          value={draft.name}
          error={errors.name ? t('error.validation') : null}
          onChange={(e) => set('name', e.target.value)}
        />
        <TextField
          label={t('editor.address')}
          className="md:col-span-3"
          required
          maxLength={300}
          autoComplete="off"
          value={draft.address}
          error={errors.address ? t('error.validation') : null}
          onChange={(e) => set('address', e.target.value)}
        />
        <TextField
          label={t('editor.city')}
          className="md:col-span-1"
          maxLength={120}
          autoComplete="off"
          value={draft.city}
          onChange={(e) => set('city', e.target.value)}
        />
        <TextField
          label={t('editor.postalCode')}
          maxLength={16}
          autoComplete="off"
          value={draft.postalCode}
          onChange={(e) => set('postalCode', e.target.value)}
        />
        <TextField
          label={t('editor.country')}
          maxLength={2}
          autoComplete="off"
          className="[&_input]:uppercase"
          value={draft.country}
          error={errors.country ? t('company.err.country') : null}
          onChange={(e) => set('country', e.target.value)}
        />
        <TextField
          label={t('editor.province')}
          maxLength={2}
          value={draft.province}
          onChange={(e) => set('province', e.target.value)}
        />
        <TextField
          label={t('editor.requiredAt')}
          type="time"
          value={draft.requiredAt}
          onChange={(e) => set('requiredAt', e.target.value)}
        />
        <TextField
          label={t('editor.windowFrom')}
          type="time"
          value={draft.windowFrom}
          onChange={(e) => set('windowFrom', e.target.value)}
        />
        <TextField
          label={t('editor.windowTo')}
          type="time"
          value={draft.windowTo}
          error={errors.window ? t('error.validation') : null}
          onChange={(e) => set('windowTo', e.target.value)}
        />
        <TextField
          label={t('editor.goods')}
          className="md:col-span-1"
          maxLength={500}
          value={draft.goods}
          onChange={(e) => set('goods', e.target.value)}
        />
        <TextField
          label={t('editor.packages')}
          inputMode="numeric"
          value={draft.packages}
          error={errors.packages ? t('error.validation') : null}
          onChange={(e) => set('packages', e.target.value)}
        />
        <TextField
          label={t('editor.cod')}
          inputMode="decimal"
          className="num"
          value={draft.cod}
          error={errors.cod ? t('error.validation') : null}
          onChange={(e) => set('cod', e.target.value)}
        />
        <TextField
          label={t('editor.loadingM')}
          inputMode="decimal"
          className="num"
          value={draft.loadingM}
          error={errors.loading ? t('error.validation') : null}
          onChange={(e) => set('loadingM', e.target.value)}
        />
        <NeedsField
          className="md:col-span-5"
          value={draft.needs}
          onChange={(v) => set('needs', v)}
        />
        <TextField
          label={t('editor.stopNotes')}
          className="md:col-span-6"
          maxLength={1000}
          value={draft.notes}
          onChange={(e) => set('notes', e.target.value)}
        />
      </div>
      <PalletFields
        value={draft.pallets}
        invalid={Boolean(errors.pallets)}
        onChange={(v) => set('pallets', v)}
      />
      {draft.kind === 'DELIVERY' && (
        <details className="group mt-3" open={Boolean(errors.weight) || undefined}>
          <summary className="flex cursor-pointer list-none items-center gap-1 text-[14px] font-semibold text-sky-ink">
            <Icon
              name="ExpandMore"
              size={18}
              className="transition-transform group-open:rotate-180"
            />
            {t('editor.cmr')}
          </summary>
          <p className="mt-2 mb-3 text-[13px] text-ink-3">{t('editor.cmrHint')}</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-6">
            <TextField
              label={t('editor.consignorName')}
              className="md:col-span-2"
              maxLength={200}
              value={draft.consignorName}
              onChange={(e) => set('consignorName', e.target.value)}
            />
            <TextField
              label={t('editor.consignorAddress')}
              className="md:col-span-4"
              maxLength={300}
              value={draft.consignorAddress}
              onChange={(e) => set('consignorAddress', e.target.value)}
            />
            <TextField
              label={t('editor.consigneeName')}
              className="md:col-span-2"
              maxLength={200}
              value={draft.consigneeName}
              onChange={(e) => set('consigneeName', e.target.value)}
            />
            <TextField
              label={t('editor.packaging')}
              className="md:col-span-2"
              maxLength={120}
              value={draft.packaging}
              onChange={(e) => set('packaging', e.target.value)}
            />
            <TextField
              label={t('editor.weightKg')}
              className="num md:col-span-2"
              inputMode="decimal"
              value={draft.weightKg}
              error={errors.weight ? t('error.validation') : null}
              onChange={(e) => set('weightKg', e.target.value)}
            />
            <TextField
              label={t('editor.marks')}
              className="md:col-span-3"
              maxLength={300}
              value={draft.marks}
              onChange={(e) => set('marks', e.target.value)}
            />
            <TextField
              label={t('editor.dangerousGoods')}
              className="md:col-span-3"
              maxLength={300}
              value={draft.dangerousGoods}
              onChange={(e) => set('dangerousGoods', e.target.value)}
            />
          </div>
        </details>
      )}
    </fieldset>
  );
}
