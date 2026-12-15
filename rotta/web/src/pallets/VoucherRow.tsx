import { useState } from 'react';
import { voucherPdfUrl, type Voucher } from '@/api/pallets';
import { useI18n } from '@/i18n/I18n';
import { dayLabel, money, todayIso } from '@/lib/format';
import { Button } from '@/ui/Button';
import { Icon } from '@/ui/Icon';
import { Chip } from '@/ui/Page';
import { AnonymizeVoucher } from './AnonymizeVoucher';
import { isValueStale, palletTypeText } from './labels';
import { VoucherActionDialog, actionTitle, type ActionKind } from './VoucherActions';

/** Етапът на отворения ваучер: дни до срока или колко е изтекъл (SPEC инв. 100). */
export function VoucherStage({ v }: { v: Voucher }) {
  const { t } = useI18n();
  if (!v.stage) return null;
  const { stage, daysLeft } = v.stage;
  if (daysLeft === 0) return <Chip tone="live">{t('pal.stage.today')}</Chip>;
  // Изтеклите без искане при издадения (ON_REQUEST) не са спешни: стойността не се дължи без искане (ал. 5).
  const late = stage === 'REQUEST_LATE' || stage === 'PAYMENT_DUE';
  const tone = late ? 'danger' : stage === 'ON_REQUEST' || daysLeft > 30 ? 'muted' : 'live';
  return <Chip tone={tone}>{t(`pal.stage.${stage}`, { n: Math.abs(daysLeft) })}</Chip>;
}

/** Един ваучер: кой на кого дължи, колко и до кога, липсващите данни, ориентировъчната сума и действията. */
export function VoucherRow({
  v,
  canWrite,
  canManage,
  canAnonymize = false,
}: {
  v: Voucher;
  canWrite: boolean;
  canManage: boolean;
  canAnonymize?: boolean;
}) {
  const { t, tag } = useI18n();
  const [acting, setActing] = useState<ActionKind | null>(null);
  const day = (iso: string) => dayLabel(iso, tag, { weekday: undefined, year: 'numeric' });
  const open = v.status === 'OPEN';
  const party = v.direction === 'ISSUED' ? v.beneficiaryName : v.obligorName;
  const actions: ActionKind[] = [
    ...(canWrite ? (['return'] as const) : []),
    ...(canWrite && !v.recoveryRequestedOn ? (['request'] as const) : []),
    ...(canManage ? (['pay', 'cancel'] as const) : []),
  ];
  return (
    <li className="flex flex-col gap-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold [overflow-wrap:anywhere]">
            <span className="num">{v.number ?? t('pal.noNumber')}</span>
            <span className="font-normal text-ink-2">
              {' · '}
              {t(`pal.dir.${v.direction}`)}
              {party ? ` · ${party}` : ''}
            </span>
          </p>
          <p className="num text-[13px] text-ink-2">
            {t('pal.line', {
              n: v.quantity,
              type: palletTypeText(t, v.palletType, v.palletTypeName),
            })}
            {v.quality ? ` (${v.quality})` : ''}
            {' · '}
            {day(v.issuedOn)}
            {open ? ` · ${t('pal.dueOn', { date: day(v.dueOn) })}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {open && <VoucherStage v={v} />}
          {open && v.returnedQty > 0 && (
            <Chip tone="muted">{t('pal.progress', { n: v.returnedQty, total: v.quantity })}</Chip>
          )}
          {v.status === 'RETURNED' && <Chip tone="ok">{t('pal.status.RETURNED')}</Chip>}
          {v.status === 'PAID' && v.paidCents !== null && v.paidOn && (
            <Chip tone="ok">
              {t('pal.status.PAID', { amount: money(v.paidCents, tag), date: day(v.paidOn) })}
            </Chip>
          )}
          {v.status === 'CANCELLED' && !v.anonymizedAt && (
            <Chip tone="muted">{t('pal.status.CANCELLED', { reason: v.cancelReason ?? '' })}</Chip>
          )}
          {v.anonymizedAt && <Chip tone="muted">{t('pal.anon.done')}</Chip>}
        </div>
      </div>
      {v.missing.length > 0 && (
        <p className="flex gap-2 text-[13px] text-amber">
          <Icon name="Report" size={16} className="shrink-0" />
          {t('pal.missing', { fields: v.missing.map((f) => t(`pal.field.${f}`)).join(', ') })}
        </p>
      )}
      {open && (
        <p className="num text-[13px] text-ink-2">
          {v.indicative
            ? t('pal.indicative', {
                amount: money(v.indicative.cents, tag),
                value: money(v.indicative.valueCents, tag),
                date: day(v.indicative.publishedOn),
              })
            : v.palletType === 'OTHER'
              ? null
              : t('pal.noValue')}
          {v.recoveryRequestedOn
            ? ` ${t(v.direction === 'ISSUED' ? 'pal.requestReceivedOn' : 'pal.requestedOn', {
                date: day(v.recoveryRequestedOn),
              })}`
            : ''}
        </p>
      )}
      {open && v.indicative && isValueStale(v.indicative.publishedOn, todayIso()) && (
        <p className="flex gap-2 text-[13px] text-amber">
          <Icon name="Report" size={16} className="shrink-0" />
          {t('pal.valueStale')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {open &&
          actions.map((a) => (
            <Button
              key={a}
              small
              variant={a === 'cancel' ? 'ghost' : 'secondary'}
              onClick={() => setActing(a)}
            >
              {t(actionTitle(a, v.direction))}
            </Button>
          ))}
        {v.direction === 'ISSUED' && !v.anonymizedAt && (
          <a
            href={voucherPdfUrl(v.id)}
            target="_blank"
            rel="noopener"
            className="inline-flex items-center gap-1 text-[14px] font-semibold text-sky-ink hover:underline"
          >
            <Icon name="PictureAsPdf" size={16} />
            {t('pal.act.pdf')}
          </a>
        )}
        {!open && !v.anonymizedAt && canAnonymize && <AnonymizeVoucher id={v.id} />}
        {!v.anonymizedAt && (
          <span className="text-[12px] text-ink-3">{t('pal.by', { name: v.createdByName })}</span>
        )}
      </div>
      {acting && <VoucherActionDialog voucher={v} kind={acting} onClose={() => setActing(null)} />}
    </li>
  );
}
