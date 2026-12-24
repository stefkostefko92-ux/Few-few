import { useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  PayrollConfig,
  useSavePayrollConfig,
  type ConfigAnswer,
  type DriverInfo,
  type InfoConfig,
} from '@/api/payroll';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { dayLabel } from '@/lib/format';
import { payErrorKey } from '@/payroll/format';
import { Button } from '@/ui/Button';
import { TextField } from '@/ui/Field';
import { Notice } from '@/ui/Page';

/**
 * Информацията за шофьора преди първата отметка (SPEC инв. 91; чл. 13 GDPR, чл. 4, ал. 3 L. 300/1970): кой е
 * администраторът, с кого се свързва, консултантът, източниците на часовете, дисциплинарната употреба и от кога.
 * Всяка промяна сменя версията — шофьорът я потвърждава отново, преди да започне нова смяна. Вдясно — точно
 * каквото вижда той; без контакт за правата — предупреждение, защото телефонът не показва нищо.
 */

type TextKey = 'infoContact' | 'infoDpo' | 'infoConsultant' | 'infoNoticeUrl';
const TEXT_KEYS: TextKey[] = ['infoContact', 'infoDpo', 'infoConsultant', 'infoNoticeUrl'];

const draftOf = (c: InfoConfig) => ({
  infoContact: c.infoContact ?? '',
  infoDpo: c.infoDpo ?? '',
  infoConsultant: c.infoConsultant ?? '',
  infoNoticeUrl: c.infoNoticeUrl ?? '',
  attendanceDisciplinary: c.attendanceDisciplinary,
});
type Draft = ReturnType<typeof draftOf>;

const URL_RE = /^https:\/\/\S+$/;
const valueOf = (v: string): string | null => v.trim() || null;

const SOURCES: Record<string, MessageKey> = {
  'true,true': 'pay.info.srcBoth',
  'true,false': 'pay.info.srcApp',
  'false,true': 'pay.info.srcTacho',
};

function Preview({ info }: { info: DriverInfo }) {
  const { t, tag } = useI18n();
  const source = SOURCES[`${info.sources.app},${info.sources.tacho}`];
  const since = info.disciplinarySince
    ? dayLabel(info.disciplinarySince, tag, {
        weekday: undefined,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
    : null;
  const rows: [MessageKey, string | null][] = [
    ['pay.info.controller', info.controller],
    ['pay.info.address', info.address],
    ['pay.info.contact', info.contact],
    ['pay.info.dpo', info.dpo],
    ['pay.info.consultant', info.consultant],
    ['pay.info.sources', source ? t(source) : null],
    [
      'pay.info.disciplinary',
      info.disciplinary
        ? since
          ? t('pay.info.discSince', { d: since })
          : t('pay.info.discYes')
        : t('pay.info.discNo'),
    ],
    ['pay.info.retention', t('pay.info.years', { n: info.retentionYears })],
    ['pay.info.notice', info.noticeUrl],
  ];
  return (
    <section aria-labelledby="pay-info-preview" className="rounded-xl bg-panel-2 p-4">
      <h4 id="pay-info-preview" className="mb-2 text-[13px] font-semibold text-ink-2">
        {t('pay.info.preview')}
      </h4>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-3">{t(k)}</dt>
            <dd className="break-words">{v ?? '—'}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[12px] text-ink-3">{t('pay.info.version', { v: info.version })}</p>
    </section>
  );
}

export function PayrollInfoForm({ answer, editable }: { answer: ConfigAnswer; editable: boolean }) {
  const { t } = useI18n();
  const save = useSavePayrollConfig();
  const [d, setD] = useState<Draft>(() => draftOf(answer.config));
  const [error, setError] = useState<MessageKey | null>(null);
  const [saved, setSaved] = useState(false);
  const urlBad = d.infoNoticeUrl.trim() !== '' && !URL_RE.test(d.infoNoticeUrl.trim());
  // Дисциплинарната употреба иска пълната информация (чл. 4, ал. 3 L. 300/1970) — сървърът казва същото.
  const noticeMissing = d.attendanceDisciplinary && d.infoNoticeUrl.trim() === '';

  function submit(e: FormEvent) {
    e.preventDefault();
    if (urlBad || noticeMissing) return;
    setError(null);
    setSaved(false);
    const info: InfoConfig = {
      infoContact: valueOf(d.infoContact),
      infoDpo: valueOf(d.infoDpo),
      infoConsultant: valueOf(d.infoConsultant),
      infoNoticeUrl: valueOf(d.infoNoticeUrl),
      attendanceDisciplinary: d.attendanceDisciplinary,
    };
    save.mutate(
      { ...PayrollConfig.parse(answer.config), ...info },
      {
        onSuccess: () => setSaved(true),
        onError: (err) =>
          setError(
            err instanceof ApiError && err.code === 'VALIDATION'
              ? 'pay.set.err.VALIDATION'
              : payErrorKey(err),
          ),
      },
    );
  }

  return (
    <section aria-labelledby="pay-info" className="flex flex-col gap-3">
      <h3 id="pay-info" className="font-bold">
        {t('pay.info.title')}
      </h3>
      <p className="text-[13px] text-ink-3">{t('pay.info.intro')}</p>
      {!answer.info && <Notice tone="error">{t('pay.info.contactMissing')}</Notice>}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form onSubmit={submit} className="flex flex-col gap-3">
          {TEXT_KEYS.map((k) => (
            <TextField
              key={k}
              label={t(`pay.info.field.${k}`)}
              hint={k === 'infoContact' ? t('pay.info.contactHint') : undefined}
              type={k === 'infoNoticeUrl' ? 'url' : 'text'}
              disabled={!editable}
              maxLength={k === 'infoNoticeUrl' ? 500 : 200}
              value={d[k]}
              error={
                k !== 'infoNoticeUrl'
                  ? null
                  : urlBad
                    ? t('pay.info.urlError')
                    : noticeMissing
                      ? t('pay.info.noticeRequired')
                      : null
              }
              onChange={(e) => setD({ ...d, [k]: e.target.value })}
            />
          ))}
          <label className="flex items-start gap-2 text-[14px]">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4"
              disabled={!editable}
              checked={d.attendanceDisciplinary}
              onChange={(e) => setD({ ...d, attendanceDisciplinary: e.target.checked })}
            />
            <span>
              {t('pay.info.field.attendanceDisciplinary')}
              <span className="block text-[12.5px] text-ink-3">
                {t('pay.info.disciplinaryHint')}
              </span>
            </span>
          </label>
          {error && <Notice tone="error">{t(error)}</Notice>}
          {saved && <Notice tone="ok">{t('pay.info.saved')}</Notice>}
          {editable && (
            <div>
              <Button
                type="submit"
                icon="Check"
                disabled={urlBad || noticeMissing || save.isPending}
              >
                {t('pay.info.save')}
              </Button>
            </div>
          )}
        </form>
        {answer.info && <Preview info={answer.info} />}
      </div>
    </section>
  );
}
