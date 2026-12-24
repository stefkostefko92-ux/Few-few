// Мастър панелът (docs/specs/platform-settings.md) — само платформеният администратор
// (`platform:settings`): имейл (Brevo), AI (Vertex в ЕС), марка, срокове и тавани. Всяка карта
// пази своя запис; тайните са само за запис. Без SETTINGS_KEK на сървъра — само за четене.

import { t } from '../i18n.js';
import { call } from './core.js';
import { brandCard, limitsCard } from './platform-forms.js';
import {
  card,
  platformError,
  saveSection,
  secretInput,
  sourceChip,
  statusLine,
  valueInput,
} from './platform-common.js';
import { badge, button, checkbox, field, h, input, loading, sectionHead, select } from './ui.js';

const EU_REGIONS = [
  'eu',
  'europe-west1',
  'europe-west3',
  'europe-west4',
  'europe-west8',
  'europe-west9',
  'europe-west10',
  'europe-west12',
  'europe-north1',
  'europe-north2',
  'europe-central2',
  'europe-southwest1',
];

/** Бутон за проверка (тестово писмо / връзка) — резултатът е код, преведен в `status`. */
function probeButton(label, path, status, okKey) {
  const run = button(label, async () => {
    run.disabled = true;
    status.replaceChildren(t('admin.loading'));
    try {
      const { result } = await call('POST', path);
      status.replaceChildren(
        result.ok ? badge('ok', t(okKey)) : badge('stop', t(`admin.platform.test.${result.code}`)),
      );
    } catch (err) {
      status.replaceChildren(badge('stop', platformError(err)));
    } finally {
      run.disabled = false;
    }
  });
  return run;
}

function enabledBox(label, flag, disabled) {
  const wrap = checkbox(label, { disabled });
  const box = wrap.querySelector('input');
  box.checked = flag.value === true;
  return {
    wrap,
    value: () => (box.checked === (flag.value === true) ? undefined : box.checked),
  };
}

function emailCard(s, rerender, message) {
  const v = s.email;
  const status = statusLine();
  if (message) status.append(message);
  const ro = !s.available;
  const on = enabledBox(t('admin.platform.email.enabled'), v.enabledFlag, ro);
  const key = secretInput(v.apiKey, { disabled: ro, placeholder: 'xkeysib-…' });
  const from = valueInput(v.fromEmail, { type: 'email', maxlength: 254, disabled: ro });
  const name = valueInput(v.fromName, { maxlength: 80, disabled: ro });
  const save = button(
    t('admin.platform.save'),
    () =>
      saveSection(
        'email',
        {
          enabled: on.value(),
          apiKey: key.value(),
          fromEmail: from.value(),
          fromName: name.value(),
        },
        status,
        rerender,
      ),
    { kind: 'primary', disabled: ro },
  );
  return card(
    'email',
    t('admin.platform.email.title'),
    t('admin.platform.email.lead'),
    h(
      'p',
      { class: 'chips' },
      badge(v.enabled ? 'ok' : 'idle', t(v.enabled ? 'admin.platform.on' : 'admin.platform.off')),
    ),
    on.wrap,
    field(t('admin.platform.email.apiKey'), key.box, {
      hint: t('admin.platform.email.apiKeyHint'),
    }),
    key.extra,
    field(t('admin.platform.email.fromEmail'), from.box),
    h('p', { class: 'hint' }, sourceChip(v.fromEmail.source)),
    field(t('admin.platform.email.fromName'), name.box),
    h(
      'div',
      { class: 'btn-row' },
      save,
      probeButton(
        t('admin.platform.email.test'),
        '/platform/settings/email/test',
        status,
        'admin.platform.email.testOk',
      ),
    ),
    status,
  );
}

function aiCard(s, rerender, message) {
  const v = s.ai;
  const status = statusLine();
  if (message) status.append(message);
  const ro = !s.available;
  const on = enabledBox(t('admin.platform.ai.enabled'), v.enabledFlag, ro);
  const project = valueInput(v.projectId, { maxlength: 30, spellcheck: 'false', disabled: ro });
  const region = select(
    EU_REGIONS.map((r) => ({ value: r, label: r })),
    v.region.value,
    { disabled: ro },
  );
  const model = valueInput(v.model, { maxlength: 70, spellcheck: 'false', disabled: ro });
  const embedding = select(
    ['gemini-embedding-001', 'off'].map((m) => ({
      value: m,
      label: t(`admin.platform.ai.emb.${m}`),
    })),
    v.embeddingModel.value,
    { disabled: ro },
  );
  // Ключът на service account: файлът се чете в браузъра и отива само към сървъра (шифрован там).
  let saJson;
  const saFile = input({ type: 'file', accept: 'application/json,.json', disabled: ro });
  saFile.addEventListener('change', async () => {
    const file = saFile.files?.[0];
    saJson = file ? await file.text() : undefined;
  });
  const sa = secretInput(v.serviceAccount, { hidden: true });
  const changed = (el, before) => (el.value === before ? undefined : el.value);
  const save = button(
    t('admin.platform.save'),
    () =>
      saveSection(
        'ai',
        {
          enabled: on.value(),
          projectId: project.value(),
          region: changed(region, v.region.value),
          model: model.value(),
          embeddingModel: changed(embedding, v.embeddingModel.value),
          serviceAccount: saJson ?? sa.value(),
        },
        status,
        rerender,
      ),
    { kind: 'primary', disabled: ro },
  );
  return card(
    'ai',
    t('admin.platform.ai.title'),
    t('admin.platform.ai.lead'),
    h(
      'p',
      { class: 'chips' },
      badge(v.enabled ? 'ok' : 'idle', t(v.enabled ? 'admin.platform.on' : 'admin.platform.off')),
    ),
    on.wrap,
    field(t('admin.platform.ai.projectId'), project.box),
    field(t('admin.platform.ai.region'), region, { hint: t('admin.platform.ai.regionHint') }),
    field(t('admin.platform.ai.model'), model.box),
    field(t('admin.platform.ai.embedding'), embedding),
    field(t('admin.platform.ai.serviceAccount'), saFile, {
      hint: v.serviceAccountEmail
        ? t('admin.platform.ai.serviceAccountOf', { email: v.serviceAccountEmail })
        : t('admin.platform.ai.serviceAccountHint'),
    }),
    sa.extra,
    h(
      'div',
      { class: 'btn-row' },
      save,
      probeButton(
        t('admin.platform.ai.test'),
        '/platform/settings/ai/test',
        status,
        'admin.platform.ai.testOk',
      ),
    ),
    status,
  );
}

export async function mount(view) {
  const cards = h('div', { class: 'platform-grid' });
  view.replaceChildren(
    sectionHead(t('admin.platform.title')),
    h('p', { class: 'muted lead' }, t('admin.platform.lead')),
    cards,
  );
  cards.append(loading());
  try {
    const { settings } = await call('GET', '/platform/settings');
    const slots = {};
    const place = (id, make) => {
      const draw = (s, message) => {
        const node = make(s, draw, message);
        if (slots[id]) slots[id].replaceWith(node);
        slots[id] = node;
        return node;
      };
      return draw(settings);
    };
    // replaceChildren не прескача null (би вмъкнал текста „null“) — само истински възли.
    const notice = settings.available
      ? []
      : [h('p', { class: 'note note-warn' }, t('admin.platform.unavailable'))];
    cards.replaceChildren(
      ...notice,
      place('email', emailCard),
      place('ai', aiCard),
      place('brand', brandCard),
      place('limits', limitsCard),
    );
  } catch (err) {
    cards.replaceChildren(h('p', { class: 'note note-warn' }, platformError(err)));
  }
  return () => undefined;
}
