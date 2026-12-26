import { h } from './dom.js';

// Марката от мастър панела (GET /api/v1/meta → productName, logo). Името влиза само през
// textContent, логото — като <img> със собствен alt (адресът е само от нашия /brand/logo).
// Без лого остава знакът на интерфейса (CSS маска на .brand::before).

const LOGO = /^\/brand\/logo(\?v=\d+)?$/;

export function applyBrand(meta) {
  const name =
    typeof meta?.productName === 'string' && meta.productName.trim() ? meta.productName.trim() : '';
  const logo = typeof meta?.logo === 'string' && LOGO.test(meta.logo) ? meta.logo : '';
  for (const el of document.querySelectorAll('.brand')) {
    if (logo) {
      el.classList.add('has-logo');
      el.replaceChildren(
        h('img', { class: 'brand-logo', src: logo, alt: name || el.textContent || '' }),
      );
    } else if (name) {
      el.textContent = name;
    }
  }
}
