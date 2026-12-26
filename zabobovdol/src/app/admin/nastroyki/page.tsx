import { requireAdmin } from "@/lib/auth";
import {
  getAdSettings,
  getDutyInfo,
  getFacebookUrl,
  getViberChannelUrl,
  getChurchServices,
  getWasteSchedule,
} from "@/lib/settings";
import {
  saveAdSettings,
  saveDutyInfo,
  saveContactSettings,
  saveViberChannel,
  saveChurchServices,
  saveWasteSchedule,
  saveSeasonalTheme,
} from "@/lib/admin/settings-actions";
import { getSeasonMode } from "@/lib/season";
import { activeSeason, SEASON_MODE_LABELS, type SeasonMode } from "@/lib/season-core";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  await requireAdmin();
  const { saved, error } = await searchParams;
  const [ad, dutyInfo, facebookUrl, viberUrl, churchServices, wasteSchedule, seasonMode] = await Promise.all([
    getAdSettings(),
    getDutyInfo(),
    getFacebookUrl(),
    getViberChannelUrl(),
    getChurchServices(),
    getWasteSchedule(),
    getSeasonMode(),
  ]);
  const seasonActive = activeSeason(new Date(), seasonMode) !== null;

  return (
    <div className="max-w-xl space-y-5">
      <h1 className="text-2xl font-bold text-slate-900">Настройки</h1>

      {saved && (
        <div className="rounded-lg bg-green-50 px-4 py-2 text-sm text-green-700">Запазено.</div>
      )}
      {error && (
        <div role="alert" className="rounded-lg bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
      )}

      <form action={saveSeasonalTheme} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Празнична украса</h2>
        <p className="text-sm text-slate-600">
          Коледна визия на сайта: сняг над долината, светлини под горната лента и пожелание.
          {seasonActive ? " В момента се показва." : " В момента не се показва."}
        </p>
        <fieldset className="space-y-2">
          <legend className="sr-only">Кога да се показва украсата</legend>
          {(Object.keys(SEASON_MODE_LABELS) as SeasonMode[]).map((m) => (
            <label key={m} className="flex min-h-tap items-center gap-3 text-base text-slate-800">
              <input type="radio" name="seasonalTheme" value={m} defaultChecked={seasonMode === m} className="h-5 w-5" />
              {SEASON_MODE_LABELS[m]}
            </label>
          ))}
        </fieldset>
        <p className="text-sm text-slate-600">
          „Автоматично“ я включва на 1 декември и я спира сама след 7 януари.
        </p>
        <button type="submit" className="btn-primary">
          Запази
        </button>
      </form>

      <form action={saveAdSettings} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Реклама</h2>
        <div>
          <label className="label" htmlFor="priceEur">
            Цена на реклама (€ на месец)
          </label>
          <input
            id="priceEur"
            name="priceEur"
            type="number"
            step="any"
            min="1"
            defaultValue={ad.priceEur}
            className="input"
          />
        </div>
        <div>
          <label className="label" htmlFor="revolutUrl">
            Линк за плащане (Revolut)
          </label>
          <input
            id="revolutUrl"
            name="revolutUrl"
            type="url"
            defaultValue={ad.revolutUrl}
            className="input"
            placeholder="https://revolut.me/..."
          />
        </div>
        <button type="submit" className="btn-primary">
          Запази
        </button>
      </form>

      <form action={saveContactSettings} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Социални мрежи</h2>
        <p className="text-sm text-slate-600">
          Връзка към Facebook страницата или групата на проекта. Ако е попълнена,
          в долната част на сайта (footer) се показва бутон към Facebook. Оставете
          празно, за да го скриете.
        </p>
        <div>
          <label className="label" htmlFor="facebookUrl">
            Facebook (адрес на страница/група)
          </label>
          <input
            id="facebookUrl"
            name="facebookUrl"
            type="url"
            defaultValue={facebookUrl}
            className="input"
            placeholder="https://www.facebook.com/..."
          />
        </div>
        <button type="submit" className="btn-primary">
          Запази
        </button>
      </form>

      <form action={saveViberChannel} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Viber канал</h2>
        <p className="text-sm text-slate-600">
          Адрес на Viber канала за известия. Ако е попълнен, на страница „Известия“ се показва бутон „Абонирай се във
          Viber“. Оставете празно, за да го скриете.
        </p>
        <div>
          <label className="label" htmlFor="viberChannelUrl">
            Viber канал (адрес)
          </label>
          <input
            id="viberChannelUrl"
            name="viberChannelUrl"
            type="url"
            defaultValue={viberUrl}
            className="input"
            placeholder="https://invite.viber.com/..."
          />
        </div>
        <button type="submit" className="btn-primary">
          Запази
        </button>
      </form>

      <form action={saveDutyInfo}className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Дежурна аптека / лекар</h2>
        <p className="text-sm text-slate-600">
          Този текст се показва на страницата „Дежурна аптека“. Обновявайте го,
          когато се сменя дежурството (напр. коя аптека работи тази седмица, до
          колко часа, телефон).
        </p>
        <div>
          <label className="label" htmlFor="dutyInfo">
            Текущо дежурство (свободен текст)
          </label>
          <textarea
            id="dutyInfo"
            name="dutyInfo"
            rows={5}
            defaultValue={dutyInfo}
            className="input"
            placeholder={"Напр.:\nТази седмица (10–16 юни) дежури Аптека „Здраве“, ул. Кирил и Методий 5, до 20:00 ч. Телефон: 0700 00 000."}
          />
        </div>
        <button type="submit" className="btn-primary">
          Запази
        </button>
      </form>

      <form action={saveChurchServices} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">Църковни служби</h2>
        <p className="text-sm text-slate-600">
          Този текст се показва в раздел „Религиозен живот“ на страница „Опознайте
          Бобов дол“. Попълнете часовете на службите и празниците. Оставете
          празно, за да го скриете.
        </p>
        <div>
          <label className="label" htmlFor="churchServices">
            Часове на службите (свободен текст)
          </label>
          <textarea
            id="churchServices"
            name="churchServices"
            rows={5}
            defaultValue={churchServices}
            className="input"
            placeholder={"Напр.:\nХрам „Свети Никола“ — неделна св. литургия от 9:00 ч.\nГолеми празници — вечерня от 17:00 ч."}
          />
        </div>
        <button type="submit" className="btn-primary">
          Запази
        </button>
      </form>

      <form action={saveWasteSchedule} className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="text-lg font-semibold text-slate-900">График за сметосъбиране</h2>
        <p className="text-sm text-slate-600">
          Показва се на страница „График за сметосъбиране“. Попълнете дните на
          извозване по квартали. Оставете празно, за да го скриете.
        </p>
        <div>
          <label className="label" htmlFor="wasteSchedule">
            Дни на извозване (свободен текст)
          </label>
          <textarea
            id="wasteSchedule"
            name="wasteSchedule"
            rows={6}
            defaultValue={wasteSchedule}
            className="input"
            placeholder={"Напр.:\n**Център** — понеделник и четвъртък\n**Миньор** — вторник и петък\n**Разделно (жълти/зелени контейнери)** — първата сряда от месеца"}
          />
        </div>
        <button type="submit" className="btn-primary">
          Запази
        </button>
      </form>
    </div>
  );
}
