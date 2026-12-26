import { useState, type FormEvent } from 'react';
import { useCreateVoucher, PALLET_TYPES, type PalletType, type VoucherInput } from '@/api/pallets';
import { useCustomers } from '@/api/queries';
import { useI18n } from '@/i18n/I18n';
import { orNull, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Segmented, SelectField, TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';
import { countOf } from '@/editor/pallets';
import { palletError } from './labels';

type Direction = VoucherInput['direction'];

/** Попълнено от „Pallet da regolare“: спирката, клиентът, видът и невърнатите. */
export interface VoucherPrefill {
  direction: Direction;
  stopId: string;
  customerId: string | null;
  palletType: PalletType;
  palletTypeName: string | null;
  quantity: number;
}

/**
 * Нов ваучер (SPEC инв. 100). Издаденият взима нашите данни от профила на фирмата и номер от брояча; при
 * получения се пише каквото е на ваучера — празното е позволено и Rotta показва какво липсва.
 */
export function VoucherDialog({
  prefill,
  onClose,
}: {
  prefill?: VoucherPrefill;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const create = useCreateVoucher();
  const customers = useCustomers();
  const [direction, setDirection] = useState<Direction>(prefill?.direction ?? 'RECEIVED');
  const [issuedOn, setIssuedOn] = useState(todayIso());
  const [type, setType] = useState<PalletType>(prefill?.palletType ?? 'EPAL');
  const [typeName, setTypeName] = useState(prefill?.palletTypeName ?? '');
  const [quantity, setQuantity] = useState(prefill ? String(prefill.quantity) : '');
  const [quality, setQuality] = useState('');
  const [customerId, setCustomerId] = useState(prefill?.customerId ?? '');
  const [number, setNumber] = useState('');
  const [obligorName, setObligorName] = useState('');
  const [obligorTaxId, setObligorTaxId] = useState('');
  const [obligorEmail, setObligorEmail] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [beneficiaryTaxId, setBeneficiaryTaxId] = useState('');
  const [tried, setTried] = useState(false);
  const issued = direction === 'ISSUED';
  const qty = countOf(quantity);
  const badName = type === 'OTHER' && !typeName.trim();
  const badBeneficiary = issued && (!beneficiaryName.trim() || !beneficiaryTaxId.trim());
  const invalid = qty === null || badName || badBeneficiary || !issuedOn;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (invalid) return;
    const common = {
      issuedOn,
      palletType: type,
      palletTypeName: type === 'OTHER' ? typeName.trim() : null,
      quantity: qty,
      quality: orNull(quality),
      customerId: customerId || null,
      stopId: prefill?.stopId ?? null,
    };
    const body: VoucherInput = issued
      ? {
          direction,
          ...common,
          beneficiaryName: beneficiaryName.trim(),
          beneficiaryTaxId: beneficiaryTaxId.trim(),
        }
      : {
          direction,
          ...common,
          number: orNull(number),
          obligorName: orNull(obligorName),
          obligorTaxId: orNull(obligorTaxId),
          obligorEmail: orNull(obligorEmail),
          beneficiaryName: orNull(beneficiaryName),
          beneficiaryTaxId: orNull(beneficiaryTaxId),
        };
    try {
      await create.mutateAsync(body);
      onClose();
    } catch {
      // the message below comes from create.error
    }
  }

  const required = (bad: boolean) => (tried && bad ? t('error.validation') : null);
  return (
    <Dialog open wide title={t('pal.new')} onClose={onClose} closeLabel={t('common.close')}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Segmented<Direction>
          label={t('pal.dir')}
          value={direction}
          onChange={setDirection}
          options={(['RECEIVED', 'ISSUED'] as const).map((v) => ({
            value: v,
            label: t(`pal.dir.${v}`),
          }))}
        />
        <p className="text-[13px] text-ink-2">{t(`pal.dir.${direction}.hint`)}</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <TextField
            label={t('pal.issuedOn')}
            type="date"
            className="num"
            required
            max={todayIso()}
            value={issuedOn}
            error={required(!issuedOn)}
            onChange={(e) => setIssuedOn(e.target.value)}
          />
          <SelectField
            label={t('pal.type')}
            value={type}
            onChange={(e) => setType(e.target.value as PalletType)}
          >
            {PALLET_TYPES.map((p) => (
              <option key={p} value={p}>
                {t(`pal.type.${p}`)}
              </option>
            ))}
          </SelectField>
          <TextField
            label={t('pal.quantity')}
            className="num"
            inputMode="numeric"
            required
            value={quantity}
            error={required(qty === null)}
            onChange={(e) => setQuantity(e.target.value)}
          />
          {type === 'OTHER' && (
            <TextField
              label={t('pal.typeName')}
              required
              maxLength={40}
              value={typeName}
              error={required(badName)}
              onChange={(e) => setTypeName(e.target.value)}
            />
          )}
          <TextField
            label={t('pal.quality')}
            maxLength={40}
            value={quality}
            onChange={(e) => setQuality(e.target.value)}
          />
          <SelectField
            label={t('pal.customer')}
            value={customerId}
            onChange={(e) => setCustomerId(e.target.value)}
          >
            <option value="">{t('pal.noCustomer')}</option>
            {(customers.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
        </div>
        {!issued && (
          <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">{t('pal.obligor')}</legend>
            <TextField
              label={t('pal.number')}
              maxLength={40}
              value={number}
              onChange={(e) => setNumber(e.target.value)}
            />
            <TextField
              label={t('pal.name')}
              maxLength={200}
              value={obligorName}
              onChange={(e) => setObligorName(e.target.value)}
            />
            <TextField
              label={t('pal.taxId')}
              className="num"
              maxLength={32}
              value={obligorTaxId}
              onChange={(e) => setObligorTaxId(e.target.value)}
            />
            <TextField
              label={t('pal.email')}
              type="email"
              maxLength={200}
              value={obligorEmail}
              onChange={(e) => setObligorEmail(e.target.value)}
            />
          </fieldset>
        )}
        <fieldset className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">{t('pal.beneficiary')}</legend>
          <TextField
            label={t('pal.name')}
            required={issued}
            maxLength={200}
            value={beneficiaryName}
            error={required(issued && !beneficiaryName.trim())}
            onChange={(e) => setBeneficiaryName(e.target.value)}
          />
          <TextField
            label={t('pal.taxId')}
            className="num"
            required={issued}
            maxLength={32}
            value={beneficiaryTaxId}
            error={required(issued && !beneficiaryTaxId.trim())}
            onChange={(e) => setBeneficiaryTaxId(e.target.value)}
          />
        </fieldset>
        {create.error && <Notice tone="error">{palletError(t, create.error)}</Notice>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="primary" disabled={create.isPending}>
            {issued ? t('pal.act.issue') : t('common.save')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
