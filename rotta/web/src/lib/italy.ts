/**
 * Същите проверки като `src/domain/italy.ts` на сървъра (M24): грешка при писане се казва във формата, преди
 * записа. Сървърът проверява отново — това е само за удобство.
 */
function numericCheck(v: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    let d = Number(v[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return (10 - (sum % 10)) % 10 === Number(v[10]);
}

/** P.IVA спрямо държавата: в Италия 11 цифри с контролна цифра, „IT“ отпред по избор; в чужбина — формата. */
export function isVatNumber(value: string, country: string): boolean {
  const v = value.replace(/[\s.-]/g, '').toUpperCase();
  if (country === 'IT') {
    const code = v.startsWith('IT') ? v.slice(2) : v;
    return /^[0-9]{11}$/.test(code) && numericCheck(code);
  }
  return /^[A-Z0-9]{2,16}$/.test(v);
}
