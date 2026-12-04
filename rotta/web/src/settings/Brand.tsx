import { useEffect, useState } from 'react';
import { useBrand, useRemoveLogo, useSetBrandColor, useUploadLogo } from '@/api/brand';
import { ApiError } from '@/api/client';
import { can, useSession } from '@/app/session';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { BrandMark } from '@/ui/BrandMark';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/Page';

const HEX = /^#[0-9a-fA-F]{6}$/;
const LOGO_ERRORS = {
  TOO_LARGE: 'brand.err.TOO_LARGE',
  UNSUPPORTED_MEDIA: 'brand.err.UNSUPPORTED_MEDIA',
  CORRUPT: 'brand.err.CORRUPT',
} as const satisfies Record<string, MessageKey>;
const isLogoError = (code: string): code is keyof typeof LOGO_ERRORS => code in LOGO_ERRORS;

/** Логото и цветът на фирмата (SPEC инв. 62): виждат ги всички, сменя ги ADMIN+. */
export function BrandSettings() {
  const { t } = useI18n();
  const me = useSession();
  const editable = can(me, 'ADMIN') && !me.support;
  const brand = useBrand();
  const setColor = useSetBrandColor();
  const uploadLogo = useUploadLogo();
  const removeLogo = useRemoveLogo();
  const [color, setDraft] = useState('#1A5FB4');
  const [error, setError] = useState<string | null>(null);
  const current = brand.data?.color ?? null;
  useEffect(() => {
    if (current) setDraft(current);
  }, [current]);

  if (!brand.data) return null;
  const b = brand.data;

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(isLogoError(code) ? t(LOGO_ERRORS[code]) : t('error.validation'));
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-4">
        <BrandMark brand={b} size={56} alt={t('brand.logo')} />
        <div className="min-w-0">
          <p className="truncate font-semibold">{b.name}</p>
          <p className="text-[13px] text-ink-3">{t('brand.preview')}</p>
        </div>
      </div>
      {editable ? (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-[13px] font-semibold text-ink-2">
              {t('brand.color')}
              <span className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={t('brand.color')}
                  className="h-10 w-12 cursor-pointer rounded-lg border border-line-strong bg-panel"
                  value={HEX.test(color) ? color.toLowerCase() : '#000000'}
                  onChange={(e) => setDraft(e.target.value.toUpperCase())}
                />
                <input
                  className="num h-10 w-28 rounded-xl border border-line-strong bg-panel px-3 font-normal text-ink"
                  aria-label={t('brand.hex')}
                  value={color}
                  maxLength={7}
                  onChange={(e) => setDraft(e.target.value.trim())}
                />
              </span>
            </label>
            <Button
              icon="Palette"
              disabled={!HEX.test(color) || color.toUpperCase() === current || setColor.isPending}
              onClick={() => run(() => setColor.mutateAsync(color.toUpperCase()))}
            >
              {t('brand.saveColor')}
            </Button>
            {current && (
              <Button
                icon="Close"
                disabled={setColor.isPending}
                onClick={() => run(() => setColor.mutateAsync(null))}
              >
                {t('brand.clearColor')}
              </Button>
            )}
          </div>
          <div className="min-w-0">
            <label className="mb-1 block text-[13px] font-semibold text-ink-2" htmlFor="brand-logo">
              {t('brand.logo')}
            </label>
            <input
              id="brand-logo"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="block w-full max-w-full text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road"
              disabled={uploadLogo.isPending}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void run(() => uploadLogo.mutateAsync(file));
              }}
            />
            <p className="mt-1 text-[13px] text-ink-3">{t('brand.logoHint')}</p>
            {b.logo && (
              <Button
                className="mt-3"
                icon="Delete"
                disabled={removeLogo.isPending}
                onClick={() => run(() => removeLogo.mutateAsync())}
              >
                {t('brand.removeLogo')}
              </Button>
            )}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
        </>
      ) : (
        <p className="text-[13px] text-ink-3">{t('brand.adminOnly')}</p>
      )}
    </div>
  );
}
