// Мастър панелът — марката (име, акцент, лого) и сроковете/таваните. Логото е растер (PNG, WebP,
// JPEG; SVG никога), проверено на сървъра по магическите байтове и с антивирус.

import { t } from '../i18n.js';
import { callDetailed, uploadRaw } from './core.js';
import {
  card,
  platformError,
  saveSection,
  sourceChip,
  statusLine,
  valueInput,
} from './platform-common.js';
import { badge, button, field, h, input } from './ui.js';

const LOGO_TYPES = 'image/png,image/webp,image/jpeg';

export function brandCard(s, rerender, message) {
  const v = s.brand;
  const status = statusLine();
  if (message) status.append(message);
  const ro = !s.available;
  const name = valueInput(v.productName, { maxlength: 40, disabled: ro });
  const accent = valueInput(v.accent, {
    maxlength: 7,
    pattern: '#[0-9a-fA-F]{6}',
    spellcheck: 'false',
    class: 'mono',
    disabled: ro,
  });
  const picker = input({ type: 'color', value: v.accent.value, disabled: ro });
  picker.setAttribute('aria-label', t('admin.platform.brand.accentPicker'));
  picker.addEventListener('input', () => {
    accent.box.value = picker.value;
  });
  accent.box.addEventListener('input', () => {
    if (/^#[0-9a-fA-F]{6}$/.test(accent.box.value)) picker.value = accent.box.value;
  });
  const save = button(
    t('admin.platform.save'),
    () =>
      saveSection('brand', { productName: name.value(), accent: accent.value() }, status, rerender),
    { kind: 'primary', disabled: ro },
  );

  const logoFile = input({ type: 'file', accept: LOGO_TYPES, disabled: ro });
  const refresh = async (note) => {
    const { settings } = await callDetailed('GET', '/platform/settings');
    rerender(settings, note);
  };
  const upload = button(
    t('admin.platform.brand.logoUpload'),
    async () => {
      const file = logoFile.files?.[0];
      if (!file) return status.replaceChildren(t('admin.platform.brand.logoPick'));
      status.replaceChildren(t('admin.loading'));
      try {
        await uploadRaw('/platform/brand/logo', file, file.type || 'application/octet-stream');
        await refresh(badge('ok', t('admin.platform.brand.logoSaved')));
      } catch (err) {
        status.replaceChildren(badge('stop', platformError(err)));
      }
    },
    { disabled: ro },
  );
  const remove = v.logo
    ? button(
        t('admin.platform.brand.logoRemove'),
        async () => {
          try {
            await callDetailed('DELETE', '/platform/brand/logo');
            await refresh(badge('ok', t('admin.platform.brand.logoRemoved')));
          } catch (err) {
            status.replaceChildren(badge('stop', platformError(err)));
          }
        },
        { disabled: ro },
      )
    : null;
  const preview = v.logo
    ? h('img', {
        class: 'brand-logo-preview',
        src: `/brand/logo?v=${s.version}`,
        alt: t('admin.platform.brand.logoAlt', { name: v.productName.value }),
        width: 160,
        height: 64,
      })
    : h('p', { class: 'muted' }, t('admin.platform.brand.noLogo'));

  return card(
    'brand',
    t('admin.platform.brand.title'),
    t('admin.platform.brand.lead'),
    field(t('admin.platform.brand.productName'), name.box),
    h('p', { class: 'hint' }, sourceChip(v.productName.source)),
    field(t('admin.platform.brand.accent'), accent.box, {
      hint: t('admin.platform.brand.accentHint'),
    }),
    h('div', { class: 'btn-row' }, picker),
    h('div', { class: 'btn-row' }, save),
    h('h3', {}, t('admin.platform.brand.logo')),
    preview,
    field(t('admin.platform.brand.logoFile'), logoFile, {
      hint: t('admin.platform.brand.logoHint'),
    }),
    h('div', { class: 'btn-row' }, upload, remove),
    status,
  );
}

const RETENTION = [
  ['retentionSessionDays', false],
  ['retentionCaseDays', true],
  ['retentionDirectDays', true],
  ['retentionGroupDays', true],
  ['retentionChannelDays', true],
  ['retentionNotificationDays', false],
  ['retentionPresenceDays', false],
  ['retentionMetadataDays', false],
  ['retentionProposalDays', true],
  ['retentionAuditDays', false],
];
const UPLOADS = ['uploadPhotoMb', 'uploadLogMb', 'uploadDocumentMb'];

/** Числово поле: празно = „върни към сървъра“; за класовете по избор 0 = „не се трие“. */
function numberInput(fieldView, ro) {
  const shown = fieldView.value === null ? '' : String(fieldView.value);
  const box = input({ type: 'number', inputmode: 'numeric', min: 0, value: shown, disabled: ro });
  return {
    box,
    value: () => {
      const raw = box.value.trim();
      if (raw === shown) return undefined;
      return raw === '' ? null : Number(raw);
    },
  };
}

export function limitsCard(s, rerender, message) {
  const v = s.limits;
  const status = statusLine();
  if (message) status.append(message);
  const ro = !s.available;
  const inputs = {};
  const row = (name, fieldView, hintKey) => {
    inputs[name] = numberInput(fieldView, ro);
    return field(t(`admin.platform.limits.${name}`), inputs[name].box, {
      hint: `${t(hintKey)} · ${t(`admin.platform.source.${fieldView.source}`)}`,
    });
  };
  const save = button(
    t('admin.platform.save'),
    () =>
      saveSection(
        'limits',
        Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value()])),
        status,
        rerender,
      ),
    { kind: 'primary', disabled: ro },
  );
  return card(
    'limits',
    t('admin.platform.limits.title'),
    t('admin.platform.limits.lead'),
    h('h3', {}, t('admin.platform.limits.retention')),
    h(
      'div',
      { class: 'form-grid' },
      ...RETENTION.map(([name, optional]) =>
        row(
          name,
          v.retention[name],
          optional ? 'admin.platform.limits.optionalHint' : 'admin.platform.limits.daysHint',
        ),
      ),
    ),
    h('h3', {}, t('admin.platform.limits.uploads')),
    h(
      'div',
      { class: 'form-grid' },
      ...UPLOADS.map((name) => row(name, v.uploadMb[name], 'admin.platform.limits.mbHint')),
    ),
    h('h3', {}, t('admin.platform.limits.email')),
    h(
      'div',
      { class: 'form-grid' },
      row('digestHour', v.digestHour, 'admin.platform.limits.hourHint'),
      row('emailDelayMinutes', v.emailDelayMinutes, 'admin.platform.limits.delayHint'),
    ),
    h('div', { class: 'btn-row' }, save),
    status,
  );
}
