import { useState } from 'react';
import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import {
  MAX_PHOTOS,
  photoUrl,
  useAddMaintenancePhoto,
  useDeleteMaintenancePhoto,
  type MaintenanceRecord,
} from '@/api/maintenance';
import { useI18n } from '@/i18n/I18n';
import type { MessageKey } from '@/i18n/it';
import { IconButton } from '@/ui/Button';
import { Notice } from '@/ui/Page';

/** Отговорите на сървъра за снимката, които имат собствена дума (инв. 24, 94). */
const PHOTO_ERRORS: Record<string, MessageKey> = {
  TOO_MANY_PHOTOS: 'mnt.err.TOO_MANY_PHOTOS',
  TOO_LARGE: 'mnt.err.TOO_LARGE',
  UNSUPPORTED_MEDIA: 'mnt.err.UNSUPPORTED_MEDIA',
  CORRUPT: 'mnt.err.CORRUPT',
};
const photoError = (e: unknown): MessageKey =>
  (e instanceof ApiError && PHOTO_ERRORS[e.code]) || errorKey(e);

/** Снимките на записа: до 5, качват се една по една, трият се с бутон под всяка. */
export function MaintenancePhotos({ record }: { record: MaintenanceRecord }) {
  const { t } = useI18n();
  const add = useAddMaintenancePhoto();
  const remove = useDeleteMaintenancePhoto();
  const [error, setError] = useState<MessageKey | null>(null);
  const busy = add.isPending || remove.isPending;
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(photoError(err));
    }
  };
  return (
    <section className="flex flex-col gap-3 border-t border-line pt-4">
      <h3 className="font-bold">{t('mnt.photos')}</h3>
      {record.photos.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {record.photos.map((p, i) => (
            <li key={p} className="flex flex-col items-center gap-1">
              <a href={photoUrl(record.id, p)} target="_blank" rel="noopener">
                <img
                  src={photoUrl(record.id, p)}
                  alt={t('mnt.photo', { n: i + 1 })}
                  width={96}
                  height={96}
                  loading="lazy"
                  className="h-24 w-24 rounded-xl border border-line object-cover"
                />
              </a>
              <IconButton
                icon="Delete"
                label={t('mnt.removePhoto', { n: i + 1 })}
                disabled={busy}
                onClick={() => void run(() => remove.mutateAsync({ id: record.id, photoId: p }))}
              />
            </li>
          ))}
        </ul>
      )}
      {record.photos.length < MAX_PHOTOS && (
        <div>
          <label
            className="mb-1 block text-[13px] font-semibold text-ink-2"
            htmlFor={`mnt-photo-${record.id}`}
          >
            {t('mnt.addPhoto')}
          </label>
          <input
            id={`mnt-photo-${record.id}`}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-describedby={`mnt-photo-${record.id}-d`}
            className="block w-full max-w-full text-[14px] text-ink-2 file:mr-3 file:h-10 file:cursor-pointer file:rounded-full file:border file:border-line-strong file:bg-panel file:px-4 file:font-semibold file:text-ink hover:file:bg-road"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void run(() => add.mutateAsync({ id: record.id, file }));
            }}
          />
          <p id={`mnt-photo-${record.id}-d`} className="mt-1 text-[13px] text-ink-3">
            {t('mnt.photosHint')}
          </p>
        </div>
      )}
      {error && <Notice tone="error">{t(error)}</Notice>}
    </section>
  );
}
