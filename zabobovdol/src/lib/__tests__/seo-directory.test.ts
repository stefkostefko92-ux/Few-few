import test from "node:test";
import assert from "node:assert/strict";
import {
  isTaxi,
  directoryDescription,
  directoryTitle,
  localityOf,
  openingHoursLd,
  businessSchemaType,
  serviceSchemaType,
} from "@/lib/seo-directory";
import { buildMetadata, guideDescription, localBusinessLd, webPageLd } from "@/lib/seo";
import { isDraftRecord } from "../../../prisma/drafts-core";

// Одитът на живия сайт от 22.12.2026 (644 адреса): 126 описания под 70 знака,
// 135 отрязани заглавия, НОИ Кюстендил с адрес „Бобов дол 2670“ в схемата и
// работно време като свободен текст. Тестът пази поправките.

const taxi = { name: "Буров Такси", description: "Таксиметров превоз. Водач: Георги Буров.", address: "", phone: "0897 953 095", hours: "" };
const noi = { name: "НОИ — Териториално поделение Кюстендил", description: "Пенсии, болнични и майчинство.", address: "ул. „България“ № 46, гр. Кюстендил", phone: "0700 14 802", hours: "Приемно време за граждани: 08:00–16:30 ч." };
const notary = { name: "Нотариус — Бобов дол", description: "", address: "", phone: "0702 62323", hours: "" };

test("заглавие на услуга/фирма: името, градът и какво има на страницата", () => {
  assert.equal(directoryTitle(taxi), "Буров Такси, Бобов дол — телефон");
  assert.equal(directoryTitle(notary), "Нотариус — Бобов дол: телефон");
  assert.equal(directoryTitle(noi), "НОИ — Териториално поделение Кюстендил: телефон, адрес");
  // Дълго име → без изброяване; никога „в Бобов дол“ за друг град.
  const long = directoryTitle({ ...taxi, name: "ГРАО — Гражданска регистрация (Община Бобов дол)", address: "ул. „27-ми октомври“ № 2, гр. Бобов дол" });
  assert.ok(long.length <= 60, `${long.length}: ${long}`);
  assert.doesNotMatch(directoryTitle(noi), /Бобов дол/);
});

test("описание: телефонът и адресът са отпред, без „Бобов дол в Бобов дол“ и без къси описания", () => {
  const d = directoryDescription(taxi);
  assert.match(d, /^Буров Такси, Бобов дол: телефон 0897 953 095\./);
  assert.ok(d.length >= 70 && d.length <= 160, `${d.length}: ${d}`);
  const n = directoryDescription(notary);
  assert.doesNotMatch(n, /Бобов дол в Бобов дол/);
  assert.ok(n.length >= 70, n);
  const k = directoryDescription(noi);
  assert.match(k, /адрес ул\. „България“ № 46, гр\. Кюстендил/);
  assert.ok(k.length <= 160, `${k.length}`);
  // Без никакви данни не измисляме телефон.
  assert.doesNotMatch(directoryDescription({ ...taxi, phone: "" }), /телефон \d|телефон\./);
});

test("населеното място идва от адреса — НОИ Кюстендил не е в Бобов дол", () => {
  assert.equal(localityOf(noi)?.city, "Кюстендил");
  assert.equal(localityOf({ ...noi, name: "НОИ — Офис Дупница", address: "ул. „Св. Иван Рилски“ № 1, гр. Дупница" })?.city, "Дупница");
  assert.equal(localityOf(notary)?.city, "Бобов дол");
  assert.equal(localityOf(taxi)?.city, "Бобов дол");
  // Както го пишат хората в админа и в /biznes/nova: слято, без „гр.“, град от две думи.
  const city = (address: string) => localityOf({ name: "Фирма", address })?.city;
  assert.equal(city("гр.Кюстендил, ул. X 1"), "Кюстендил");
  assert.equal(city("гр.Дупница"), "Дупница");
  assert.equal(city("Кюстендил, ул. Демокрация 1"), "Кюстендил");
  assert.equal(city("ул. Витоша 5, София"), "София");
  assert.equal(city("град Сапарева баня, ул. Германея 1"), "Сапарева баня");
  assert.equal(city("ул. „Димитър Благоев“ 1, Бобов дол"), "Бобов дол");
  assert.equal(city("ул. „Стубело“ 33"), "Бобов дол", "адрес без град — справочникът е местен");
  assert.equal(city("ул. „Софийска“ 3"), "Бобов дол", "улица, която само прилича на град");
  // Национална линия без адрес (112, БДЖ) — няма местен адрес.
  assert.equal(localityOf({ name: "Спешни случаи 112", address: "", description: "" }), null);

  const ld = localBusinessLd({ ...noi, schemaType: "GovernmentOffice" }) as { address?: { addressLocality?: string; postalCode?: string } };
  assert.equal(ld.address?.addressLocality, "Кюстендил");
  assert.equal(ld.address?.postalCode, undefined, "2670 е пощенският код на Бобов дол");
  const home = localBusinessLd({ ...notary, address: "ул. „Димитър Благоев“ 1, гр. Бобов дол" }) as { address?: { postalCode?: string } };
  assert.equal(home.address?.postalCode, "2670");
  assert.ok(!("address" in localBusinessLd({ name: "Спешни случаи 112", phone: "112" })));
});

test("работното време е по schema.org, а не свободен текст", () => {
  assert.deepEqual(openingHoursLd("Пон–Пет 08:30–17:00"), [
    { "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: "08:30", closes: "17:00" },
  ]);
  const two = openingHoursLd("Пон–Пет 09:00–14:00, 15:00–19:00; събота и неделя — затворено");
  assert.equal(two?.length, 2);
  const always = openingHoursLd("Денонощно (24/7)");
  assert.equal(always?.[0].dayOfWeek.length, 7);
  assert.equal(always?.[0].opens, "00:00");
  assert.equal(always?.[0].closes, "23:59");
  assert.equal(openingHoursLd("по уговорка"), null, "неразбираем текст не се измисля");
  const ld = localBusinessLd({ ...notary, hours: "Пон–Пет 08:30–17:00" });
  assert.ok(!("openingHours" in ld));
  assert.ok("openingHoursSpecification" in ld);
});

test("типът в схемата отговаря на мястото", () => {
  const s = (category: string, name: string) => serviceSchemaType(category, name);
  assert.equal(s("HEALTH", "Аптека — Бобов дол"), "Pharmacy");
  assert.equal(s("HEALTH", "РЗОК Кюстендил (здравна каса)"), "GovernmentOffice");
  assert.equal(s("HEALTH", "Зъболекар (стоматолог) — Бобов дол"), "Dentist");
  assert.equal(s("EMERGENCY", "Полиция — РУ на МВР Бобов дол"), "PoliceStation");
  assert.equal(s("EDUCATION", "ДГ „Дружба“"), "Preschool");
  assert.equal(s("EDUCATION", "НЧ „Просвета-1903“ — Бобов дол"), "Library");
  assert.equal(s("EDUCATION", "СУ „Христо Ботев“"), "School");
  assert.equal(s("OTHER", "Тързийска работилница"), "LocalBusiness", "„рзи“ вътре в дума не е РЗИ");
  assert.equal(s("HEALTH", "РЗИ — Кюстендил"), "GovernmentOffice");
  assert.equal(s("TRANSPORT", "Буров Такси"), "LocalBusiness");
  assert.equal(s("ADMIN", "Община Бобов дол"), "GovernmentOffice");
  assert.equal(s("ADMIN", "EasyPay — плащане на сметки и данъци (в брой)"), "FinancialService");
  // „такси“ е и множествено число на „такса“: данъчната служба не е таксиметрова фирма.
  assert.equal(s("ADMIN", "Местни данъци и такси (Община Бобов дол)"), "GovernmentOffice");
  assert.ok(!isTaxi("Местни данъци и такси (Община Бобов дол)"));
  for (const n of ["Буров Такси", "Такси Емил", "Такси Радина (НИРА-1219)"]) assert.ok(isTaxi(n), n);
  const b = (category: string, name: string, description = "") => businessSchemaType(category, name, description);
  assert.equal(b("SHOP", "T-MARKET — Бобов дол", "Супермаркет — хранителни стоки"), "GroceryStore");
  assert.equal(b("FOOD", "Ресторант „Централ“ — Бобов дол"), "Restaurant");
  assert.equal(b("SERVICE", "Банкомат Банка ДСК — кв. Христо Ботев"), "AutomatedTeller");
  assert.equal(b("SERVICE", "Банка ДСК — Бобов дол"), "BankOrCreditUnion");
  assert.equal(b("HEALTH", "Фризьорски салон — Бобов дол"), "HairSalon");
  assert.equal(b("SERVICE", "Бензиностанция Петрол — Бобов дол"), "GasStation");
  assert.equal(b("OTHER", "МАГ ООД"), "LocalBusiness");
});

test("дълго заглавие отпада името на сайта, вместо да се среже", () => {
  const long = buildMetadata({ title: "Как да си извадя удостоверение онлайн (напр. за наследници)?", path: "/x" });
  assert.deepEqual(long.title, { absolute: "Как да си извадя удостоверение онлайн (напр. за наследници)?" });
  const short = buildMetadata({ title: "Местни данъци в Бобов дол", path: "/x" });
  assert.equal(short.title, "Местни данъци в Бобов дол", "късото остава с шаблона „… · За Бобов дол“");
});

test("описание на ръководство: кратък отговор се допълва със стъпките", () => {
  const d = guideDescription("Будилникът ви събужда в избран час.", ["Отворете приложението „Часовник“.", "Изберете „Будилник“ → „+“.", "Нагласете часа и запазете."]);
  assert.match(d, /^Будилникът ви събужда в избран час\. 3 стъпки: Отворете приложението „Часовник“\./);
  assert.ok(d.length >= 100 && d.length <= 156, `${d.length}: ${d}`);
  // Достатъчно дълъг отговор остава непроменен.
  const lead = "Помощта за отопление се получава от Дирекция „Социално подпомагане“, като подадете заявление на място, по пощата или онлайн.";
  assert.equal(guideDescription(lead, ["Стъпка."]), lead);
  assert.equal(guideDescription("Кратко.", []), "Кратко.");
});

test("WebPage носи датата на последната редакция — същата, която вижда човекът", () => {
  assert.equal((webPageLd({ name: "х", path: "/x", dateModified: "2026-12-22" }) as { dateModified?: string }).dateModified, "2026-12-22");
  assert.ok(!("dateModified" in webPageLd({ name: "х", path: "/x" })));
});

test("чернова е само празен запис с текста за попълване или „(пример)“", () => {
  const note = "Стоматологични услуги. Чернова. Попълнете липсващите данни (телефон, адрес, работно време) и сложете отметка „Публикувано“.";
  assert.ok(isDraftRecord({ name: "Зъболекар", description: note, phone: "" }));
  assert.ok(isDraftRecord({ name: "Спешна медицинска помощ (пример)", description: "Денонощна.", phone: "000 000 000" }));
  assert.ok(!isDraftRecord({ name: "Зъболекар", description: note, phone: "0702 12345" }), "попълнен запис не се скрива");
  // Попълнен без главния телефон — пак е на човек (адрес, работно време, втори телефон, имейл).
  for (const filled of [{ address: "ул. „27-ми октомври“ 5" }, { hours: "Пон–Пет 08:00–17:00" }, { phone2: "0888 123 456" }, { email: "poshta@example.bg" }]) {
    assert.ok(!isDraftRecord({ name: "Български пощи", description: note, phone: "", ...filled }), JSON.stringify(filled));
  }
  // Примерният запис има измислен адрес — той не го прави истински.
  assert.ok(isDraftRecord({ name: "Община Бобов дол (пример)", description: "Информация.", phone: "", address: "пл. „27-ми октомври“ (пример)" }));
  assert.ok(!isDraftRecord({ name: "Аптека — Бобов дол", description: "Аптека.", phone: "" }));
});
