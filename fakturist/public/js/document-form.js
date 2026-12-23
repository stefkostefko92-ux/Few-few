// New document form (views/app/document-new.ejs): picking a contact fills the recipient in place, and
// picking an item by name fills unit, price and VAT of that line. Without this file the "Fill in" button
// reloads the form with the contact (server-side) and the item list still suggests names.
(() => {
  'use strict';
  const form = document.querySelector('form.doc-form');
  if (!form) return;
  const set = (name, value) => {
    const field = form.querySelector(`[name="${name}"]`);
    if (field && typeof value === 'string') field.value = value;
  };

  let suggestLanguage = () => {};

  const picker = document.querySelector('[data-party-select]');
  if (picker) {
    const fill = document.querySelector('[data-party-fill]');
    if (fill) fill.hidden = true;
    picker.addEventListener('change', () => {
      const option = picker.selectedOptions[0];
      if (!option || !option.value) return;
      const d = option.dataset;
      set('buyer[name]', d.name);
      set('buyer[legalId]', d.legalId);
      set('buyer[vatId]', d.vatId);
      set('buyer[street]', d.street);
      set('buyer[city]', d.city);
      set('buyer[postalCode]', d.postalCode);
      set('buyer[countryCode]', d.countryCode);
      set('buyer[email]', d.email);
      // Празното изчиства стария адрес — иначе той остава при друг получател.
      set('buyer[eScheme]', d.eScheme ?? '');
      set('buyer[eValue]', d.eValue ?? '');
      // Задаването на value не праща `change` — подсказването за езика се вика тук.
      suggestLanguage();
    });
  }

  // Редовете: „+ Добави ред“ клонира последния ред с нов индекс (без таван от 6); таванът е 200 — колкото
  // носи формата (parameterLimit в src/routes/mount.ts).
  const MAX_LINES = 200;
  const body = form.querySelector('[data-lines]');
  const addButton = form.querySelector('[data-add-line]');
  const addLine = () => {
    if (!body || body.rows.length >= MAX_LINES) return null;
    const last = body.rows[body.rows.length - 1];
    const index = body.rows.length;
    const row = last.cloneNode(true);
    row.cells[0].querySelector('span').textContent = String(index + 1);
    for (const error of row.querySelectorAll('.field-error')) error.remove();
    for (const field of row.querySelectorAll('input, select')) {
      field.name = field.name.replace(/^lines\[\d+\]/, `lines[${index}]`);
      if (field.dataset.line !== undefined) field.dataset.line = String(index);
      // Грешката от сървъра принадлежи на стария ред.
      field.id = `f-${field.name}`;
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-describedby');
      const label = field.getAttribute('aria-label');
      if (label) field.setAttribute('aria-label', label.replace(/\d+$/, String(index + 1)));
      if (field instanceof HTMLSelectElement) {
        field.selectedIndex = Math.max(
          0,
          [...field.options].findIndex((o) => o.defaultSelected),
        );
      } else {
        field.value = field.name.endsWith('[rate]') ? '20' : '';
      }
    }
    body.appendChild(row);
    if (body.rows.length >= MAX_LINES && addButton) addButton.disabled = true;
    return row;
  };
  if (body && addButton) {
    // Сървърът дава шест празни реда (за без скрипт); тук остават три — „+ Добави ред“ прави още.
    while (body.rows.length > 3) {
      const last = body.rows[body.rows.length - 1];
      const filled = [
        ...last.querySelectorAll(
          'input[name$="[name]"], input[name$="[quantity]"], input[name$="[netPrice]"]',
        ),
      ];
      if (filled.some((f) => f.value) || last.querySelector('[aria-invalid]')) break;
      last.remove();
    }
    addButton.hidden = false;
    addButton.addEventListener('click', () => {
      const row = addLine();
      row?.querySelector('input')?.focus();
    });
  }

  // Чуждестранен получател → двуезичен PDF, докато човекът сам не е избрал езика.
  const language = form.querySelector('[data-pdf-language]');
  const country = form.querySelector('[name="buyer[countryCode]"]');
  if (language && country) {
    let chosen = false;
    language.addEventListener('change', () => {
      chosen = true;
    });
    const suggest = () => {
      if (chosen) return;
      const code = country.value.trim().toUpperCase();
      language.value = code && code !== 'BG' ? 'bg-en' : 'bg';
    };
    country.addEventListener('change', suggest);
    country.addEventListener('input', suggest);
    suggestLanguage = suggest;
    // При зареждане — само за нова форма (копие на документ или проформа носи своя език).
    const copy = form.querySelector('[name="replaces"], [name="fromProforma"]');
    if (!copy && !document.getElementById('doc-problems')) suggest();
  }

  const list = document.getElementById('catalog-items');
  if (list) {
    const byName = new Map();
    for (const option of list.options) byName.set(option.value, option.dataset);
    form.addEventListener('change', (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !input.dataset.line) return;
      const item = byName.get(input.value);
      const line = input.dataset.line;
      // Кодът е на артикула: друго наименование го изчиства, иначе редът носи чужд код.
      set(`lines[${line}][itemCode]`, item?.code ?? '');
      if (!item) return;
      set(`lines[${line}][unitCode]`, item.unit);
      set(`lines[${line}][netPrice]`, item.price);
      set(`lines[${line}][category]`, item.category);
      set(`lines[${line}][rate]`, item.rate);
      const quantity = form.querySelector(`[name="lines[${line}][quantity]"]`);
      if (quantity && !quantity.value) quantity.value = '1';
    });

    // „Добави от артикулите“: попълва първия празен ред (или нов) с името, мярката, цената и ДДС.
    const itemPicker = document.querySelector('[data-item-picker]');
    const itemSelect = document.querySelector('[data-item-select]');
    if (itemPicker && itemSelect && body) {
      itemPicker.hidden = false;
      itemSelect.addEventListener('change', () => {
        const item = byName.get(itemSelect.value);
        if (!item) return;
        const empty = [...body.rows].find((r) => !r.querySelector('input[data-line]')?.value);
        const row = empty ?? addLine();
        const input = row?.querySelector('input[data-line]');
        if (!input) return;
        input.value = itemSelect.value;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        itemSelect.value = '';
      });
    }
  }

  // Прибраните секции: поле с грешка в тях се отваря; категория без ДДС отваря основанието, K — и доставката,
  // кредитно и дебитно известие — „Към фактура“.
  const openSection = (event) => {
    const section = event.target.closest('details');
    if (section) section.open = true;
  };
  form.addEventListener('invalid', openSection, true);
  const reveal = (kind) => {
    for (const section of form.querySelectorAll(`details[data-open-on="${kind}"]`))
      section.open = true;
  };
  form.addEventListener('change', (event) => {
    const { name = '', value } = event.target;
    if (name === 'typeCode' && (value === '381' || value === '383')) reveal('note');
    if (name.startsWith('lines') && name.endsWith('[category]') && value !== 'S') {
      reveal('zero');
      if (value === 'K') reveal('K');
    }
  });
  // Връзка от списъка с грешки към поле в прибрана секция: първо я отваря.
  for (const link of document.querySelectorAll('#doc-problems a[href^="#f-"]')) {
    link.addEventListener('click', () => {
      const target = document.getElementById(link.getAttribute('href').slice(1));
      if (target) openSection({ target });
    });
  }

  // „Издай“ се изпраща веднъж: вторият клик докато страницата зарежда не прави нищо (сървърът пак пази
  // с еднократния ключ на формата — src/documents/submission.ts).
  for (const form of document.querySelectorAll('form[data-once]')) {
    form.addEventListener('submit', (event) => {
      if (form.dataset.sent === '1') {
        event.preventDefault();
        return;
      }
      form.dataset.sent = '1';
      form.setAttribute('aria-busy', 'true');
    });
  }
})();

// Живият сбор над „Издай“: основа · ДДС · общо. Само цели числа (BigInt), без float; закръгляне „half up“ и
// групиране по категория и ставка, както в src/einvoice/calculate.ts. Ориентировъчно: авансите и
// окончателната сума ги смята сървърът. Без скрипт блокът не се показва.
(() => {
  'use strict';
  const form = document.querySelector('form.doc-form');
  const box = document.querySelector('[data-doc-sum]');
  if (!form || !box || typeof BigInt !== 'function') return;

  // „12,50“ → { v: 1250n, s: 2 }; нещо друго → null (редът не се брои).
  const dec = (raw) => {
    const m = /^(-?)(\d{1,15})(?:\.(\d{1,6}))?$/.exec(raw.replace(/\s/g, '').replace(',', '.'));
    if (!m) return null;
    const v = BigInt(m[2] + (m[3] ?? ''));
    return { v: m[1] ? -v : v, s: (m[3] ?? '').length };
  };
  // Число със `scale` знака → цели центове.
  const cents = (v, scale) => {
    if (scale <= 2) return v * 10n ** BigInt(2 - scale);
    const d = 10n ** BigInt(scale - 2);
    const q = ((v < 0n ? -v : v) + d / 2n) / d;
    return v < 0n ? -q : q;
  };
  const field = (row, key) => row.querySelector(`[name$="[${key}]"]`)?.value.trim() ?? '';
  const lineNet = (row) => {
    const quantity = dec(field(row, 'quantity'));
    const price = dec(field(row, 'netPrice'));
    if (!field(row, 'name') || !quantity || !price) return null;
    const gross = cents(quantity.v * price.v, quantity.s + price.s);
    const discount = dec(field(row, 'discount'));
    return discount ? gross - cents(gross * discount.v, discount.s + 4) : gross;
  };

  const locale = box.dataset.lang === 'bg' ? 'bg-BG' : 'en-GB';
  const show = (value) => {
    const abs = value < 0n ? -value : value;
    const text = `${value < 0n ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`;
    const code = (form.querySelector('[name="currency"]')?.value || 'EUR').trim().toUpperCase();
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(text);
    } catch {
      return `${text} ${code}`;
    }
  };

  const update = () => {
    const groups = new Map();
    let net = 0n;
    for (const row of form.querySelectorAll('[data-lines] tr')) {
      const value = lineNet(row);
      const out = row.querySelector('.line-sum');
      if (out) out.textContent = value === null ? '' : show(value);
      if (value === null) continue;
      net += value;
      const category = field(row, 'category') || 'S';
      const rate = category === 'O' ? null : dec(field(row, 'rate') || '0');
      const key = `${category}|${rate ? cents(rate.v, rate.s) : '-'}`;
      const group = groups.get(key) ?? { taxable: 0n, rate };
      group.taxable += value;
      groups.set(key, group);
    }
    let vat = 0n;
    // taxable (центове) × ставка / 100 → центове.
    for (const { taxable, rate } of groups.values())
      if (rate) vat += cents(taxable * rate.v, rate.s + 4);
    box.querySelector('[data-sum="net"]').textContent = show(net);
    box.querySelector('[data-sum="vat"]').textContent = show(vat);
    box.querySelector('[data-sum="total"]').textContent = show(net + vat);
  };

  box.hidden = false;
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  update();
})();
