// Мастър панелът — общото за разделите: източникът на стойността, полето-тайна (само за запис),
// записът на раздел с превод на кода за грешка. Тайните НИКОГА не се показват: сървърът връща само
// „зададена ли е“ и откъде; празно поле = без промяна, „Премахни“ = връщане към сървъра (.env).

import { has, t } from '../i18n.js';
import { callDetailed } from './core.js';
import { badge, button, errText, h, input } from './ui.js';

/** Източникът на стойността: панел / сървър (.env) / подразбиране. */
export function sourceChip(source) {
  return h('span', { class: 'chip muted small' }, t(`admin.platform.source.${source}`));
}

/** Текстът на грешката: първо специфичният код на панела, после общият. */
export function platformError(err) {
  const key = `admin.platform.err.${err?.code}`;
  return err?.code && has(key) ? t(key) : errText(err);
}

/**
 * Поле-тайна: парола без стойност, знак „Impostata/Non impostata“ + източник, „Премахни“ само ако
 * е от панела. `value()` → undefined (без промяна) | низ | null (премахни).
 */
export function secretInput(view, props = {}) {
  let cleared = false;
  const box = input({
    type: 'password',
    autocomplete: 'new-password',
    spellcheck: 'false',
    maxlength: 300,
    ...props,
  });
  const state = h(
    'span',
    { class: 'secret-state' },
    badge(
      view.set ? 'ok' : 'idle',
      t(view.set ? 'admin.platform.secretSet' : 'admin.platform.secretUnset'),
    ),
    view.set ? sourceChip(view.source) : null,
  );
  const remove =
    view.source === 'panel'
      ? button(
          t('admin.platform.secretRemove'),
          () => {
            cleared = true;
            box.value = '';
            remove.disabled = true;
          },
          { small: true },
        )
      : null;
  return {
    box,
    extra: h('div', { class: 'secret-row' }, state, remove),
    value: () => (box.value.trim() !== '' ? box.value.trim() : cleared ? null : undefined),
  };
}

/** Текстово поле от ефективната стойност; `value()` → undefined, ако не е пипнато. */
export function valueInput(fieldView, props = {}) {
  const initial = fieldView.value ?? '';
  const box = input({ ...props, value: String(initial) });
  return {
    box,
    value: () => {
      const v = box.value.trim();
      if (v === String(initial)) return undefined;
      return v === '' ? null : v;
    },
  };
}

/**
 * Запис на раздел: само променените полета. Успех → `onSaved(view, съобщение)` прерисува картата
 * със съобщението в същия `status`; грешка → преведеният код в `status` (един на карта).
 */
export async function saveSection(section, patch, status, onSaved) {
  const body = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
  if (Object.keys(body).length === 0) {
    status.replaceChildren(t('admin.platform.nothingChanged'));
    return;
  }
  status.replaceChildren(t('admin.loading'));
  try {
    const res = await callDetailed('PUT', `/platform/settings/${section}`, body);
    onSaved(res.settings, badge('ok', t('admin.platform.saved')));
  } catch (err) {
    status.replaceChildren(badge('stop', platformError(err)));
  }
}

/** Един `status` на карта — за запис и за проверките (тестово писмо, връзка с Vertex). */
export const statusLine = () => h('p', { role: 'status', class: 'platform-status' });

/** Карта = регион с име (h2). */
export function card(id, title, lead, ...children) {
  return h(
    'section',
    { class: 'platform-card', 'aria-labelledby': `pm-${id}` },
    h('h2', { id: `pm-${id}` }, title),
    lead ? h('p', { class: 'muted' }, lead) : null,
    ...children,
  );
}
