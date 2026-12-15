import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import { contractFileName, useContract, type ContractParty } from '@/api/contract';
import type { CompanyRow } from '@/api/master';
import { useI18n } from '@/i18n/I18n';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/**
 * Готовият договор (SPEC инв. 67): нашите данни (Carbon Stealth VCC) са вътре; тук се попълва само клиентът и се
 * сваля PDF за подпис. За фирма от списъка данните се пазят и следващия път са попълнени.
 */
export function ContractDialog({
  company,
  onClose,
}: {
  company: CompanyRow | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const make = useContract();
  const saved = company?.contractParty;
  const [f, setF] = useState<ContractParty>({
    ragioneSociale: saved?.ragioneSociale ?? company?.name ?? '',
    sedeLegale: saved?.sedeLegale ?? '',
    partitaIva: saved?.partitaIva ?? company?.vatNumber ?? '',
    codiceFiscale: saved?.codiceFiscale ?? '',
    rappresentante: saved?.rappresentante ?? company?.owner?.name ?? '',
    qualifica: saved?.qualifica ?? 'legale rappresentante',
    email: saved?.email ?? company?.owner?.email ?? '',
    pec: saved?.pec ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof ContractParty) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const party: ContractParty = {
      ...f,
      codiceFiscale: f.codiceFiscale?.trim() || undefined,
      pec: f.pec?.trim() || undefined,
    };
    try {
      const blob = await make.mutateAsync({ ...(company ? { companyId: company.id } : {}), party });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = contractFileName(party.ragioneSociale);
      a.click();
      URL.revokeObjectURL(url);
      onClose();
    } catch (err) {
      setError(
        t(err instanceof ApiError && err.code === 'VALIDATION' ? 'contract.err' : 'error.generic'),
      );
    }
  }

  return (
    <Dialog
      open
      wide
      title={company ? t('contract.titleFor', { name: company.name }) : t('contract.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="text-[14px] text-ink-2">{t('contract.lead')}</p>
        <div className="grid gap-4 md:grid-cols-2">
          <TextField
            label={t('contract.ragioneSociale')}
            required
            minLength={2}
            maxLength={200}
            value={f.ragioneSociale}
            onChange={set('ragioneSociale')}
          />
          <TextField
            label={t('contract.partitaIva')}
            hint={t('contract.partitaIvaHint')}
            required
            className="num"
            maxLength={24}
            value={f.partitaIva}
            onChange={set('partitaIva')}
          />
          <TextField
            label={t('contract.sedeLegale')}
            required
            minLength={5}
            maxLength={300}
            className="md:col-span-2"
            value={f.sedeLegale}
            onChange={set('sedeLegale')}
          />
          <TextField
            label={t('contract.codiceFiscale')}
            className="num"
            maxLength={16}
            value={f.codiceFiscale ?? ''}
            onChange={set('codiceFiscale')}
          />
          <TextField
            label={t('contract.email')}
            type="email"
            required
            value={f.email}
            onChange={set('email')}
          />
          <TextField
            label={t('contract.rappresentante')}
            required
            minLength={2}
            maxLength={120}
            value={f.rappresentante}
            onChange={set('rappresentante')}
          />
          <TextField
            label={t('contract.qualifica')}
            required
            minLength={2}
            maxLength={80}
            value={f.qualifica}
            onChange={set('qualifica')}
          />
          <TextField
            label={t('contract.pec')}
            type="email"
            value={f.pec ?? ''}
            onChange={set('pec')}
          />
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <div>
          <Button type="submit" variant="primary" icon="Download" disabled={make.isPending}>
            {t('contract.download')}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
