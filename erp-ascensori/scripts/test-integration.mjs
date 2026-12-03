// Пуска интеграционния слой срещу ИЗОЛИРАНА тестова база и реален сървър.
//   npm run test:int
// Изисква достъпен PostgreSQL (виж TEST_PG_URL). Базата се пресъздава всеки път,
// за да е детерминистично; сървърът се вдига на свободен порт и се спира накрая.

import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = Number(process.env.TEST_PORT ?? 3021);
const BASE = `http://127.0.0.1:${PORT}`;
// Административна връзка (за DROP/CREATE DATABASE) и име на тестовата база.
const ADMIN_URL =
  process.env.TEST_PG_ADMIN_URL ??
  "postgresql://erp:erp@127.0.0.1:5433/postgres";
const DB = process.env.TEST_PG_DB ?? "erp_ascensori_test";
const DB_URL = ADMIN_URL.replace(/\/[^/]*$/, `/${DB}`);

// TEST_SOLO е инструмент за РАЗСЛЕДВАНЕ, не режим на работа.
//
// Ако остане зададен в средата на CI (изтекла стойност в repo vars, копиран
// ред в друг workflow), пакетът пуска ЕДИН файл и излиза с нула — тоест
// докладва зелено, докато останалите тестове изобщо не са тръгнали. Провалът
// тук е тих и точно затова е опасен. GitHub Actions винаги задава `CI=true`.
if (process.env.CI && process.env.TEST_SOLO) {
  console.error(
    `✖ TEST_SOLO="${process.env.TEST_SOLO}" е зададена в CI: пакетът би пуснал` +
      ` само един файл и би докладвал зелено. Разрешено е само локално.`,
  );
  process.exit(1);
}

const env = {
  ...process.env,
  DATABASE_URL: DB_URL,
  SESSION_SECRET: "integration_test_session_secret_32_chars_min",
  AUDIT_HMAC_KEY: "integration_test_audit_hmac_key_32_chars_min",
  // Печатът на рапортите (docs/spec/rapporto-intervento.md, т. 6) — различен от другите два ключа.
  CHIAVE_SIGILLO: "integration_test_chiave_sigillo_rapporti_32_chars_min",
  // Метриките са зад токен — пакетът трябва да има с какво да ги поиска.
  HEALTH_TOKEN: "integration_test_health_token",
  // QR етикетите отказват да се генерират без публичен адрес — нарочно.
  APP_URL: "http://127.0.0.1:3021",
  // Хранилището на прикачените файлове — в папката на пакета, не в системната:
  // тестът пише реални файлове и ги трие след себе си.
  STORAGE_DIR: process.env.TEST_STORAGE_DIR ?? ".test-allegati",
  // Връзката с Rilievi (docs/spec/rilievi.md): фалшивият сървър на тестовете
  // (`tests/integration/_rilievi.ts`) и ключ за шифроване на ключа му.
  RILIEVI_URL: "http://127.0.0.1:47811",
  CHIAVE_CIFRATURA: "test_chiave_cifratura_almeno_32_caratteri",
  // Таваните на Rilievi остават НИСКИ: тестът ги удря в чисти фирми (429).
  // Фирменият е между личния и двойния личен — за да се види всеки поотделно.
  RATE_LIMIT_RILIEVI: "40",
  RATE_LIMIT_RILIEVI_AZIENDA: "70",
  // тестовете правят десетки входа — вдигаме тавана, за да не удрят rate limit-а
  RATE_LIMIT_LOGIN: "10000",
  RATE_LIMIT_REFRESH: "10000",
  RATE_LIMIT_SDI: "10000",
  // Прозорецът „паралелен таб" при подновяване: в продукция 20 s, тук кратък,
  // за да може тестът да докаже, че СЛЕД него повторната употреба сваля сесията.
  REFRESH_GRAZIA_MS: "1500",
  // Канал за подаване към SDI: изключен по подразбиране (и правилно), но
  // тогава маршрутът връща 503 ПРЕДИ всяка друга проверка — и правилата за
  // идемпотентност, състояние и дублиране остават непроверени. Тук се задава
  // адрес на посредник, който НЕ се вика: изпращач още няма, а маршрутът само
  // подготвя файла и маркира състоянието.
  SDI_CANALE: "intermediario",
  // `.invalid` е резервиран (RFC 2606) и по определение НЕ се резолвира: в деня,
  // в който под маршрута застане реален изпращач, пакетът получава мигновена
  // грешка от DNS вместо да опита истинска изходяща заявка от CI. Адрес с
  // истински TLD (`esempio.it`) някой ден щеше да тръгне навън.
  SDI_INTERMEDIARIO_URL: "https://intermediario.invalid/api",
  NODE_ENV: "production",
  // Задължителният втори фактор е ИЗКЛЮЧЕН само тук: демо акаунтите на
  // MASTER/ADMIN се ползват от десетки тестове паралелно, а една стъпка на
  // TOTP е един вход. Правилото има свой тест (password-policy.test.ts), а
  // потокът за включване — e2e (sicurezza.spec.ts).
  MFA_OBBLIGATORIA: "0",
};

// Предпазител: DROP DATABASE върви срещу СЪЩИЯ Postgres, на който е dev базата.
// Една сгрешена променлива и `erp_ascensori` изчезва безвъзвратно.
if (!/_test$/.test(DB)) {
  console.error(`✗ TEST_PG_DB трябва да завършва на "_test" (получено: ${DB})`);
  process.exit(1);
}

function psql(sql, url = ADMIN_URL) {
  execFileSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-c", sql], {
    stdio: "pipe",
  });
}

let server;
async function fermaServer() {
  if (!server || server.exitCode !== null) return;
  const fine = new Promise((res) => server.once("close", res));
  try {
    process.kill(-server.pid, "SIGTERM"); // цялата процесна група
  } catch {
    server.kill("SIGTERM");
  }
  await Promise.race([fine, sleep(5000)]);
  if (server.exitCode === null) {
    try {
      process.kill(-server.pid, "SIGKILL");
    } catch {
      server.kill("SIGKILL");
    }
    await Promise.race([fine, sleep(2000)]);
  }
}

async function main() {
  console.log(`▸ подготвям тестовата база ${DB}`);
  psql(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  psql(`CREATE DATABASE ${DB}`);

  // МИГРАЦИИ, не `db push`: така пакетът проверява и че историята на миграциите
  // изгражда точно живата схема (drift се хваща тук, не при клиента), и че
  // политиките за RLS реално се появяват — `db push` не изпълнява SQL миграции.
  console.log("▸ схема (миграции) + демо данни");
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    env,
    stdio: "inherit",
  });
  execFileSync("npx", ["tsx", "prisma/seed.ts"], { env, stdio: "inherit" });

  console.log("▸ билд");
  execFileSync("npx", ["next", "build"], { env, stdio: "pipe" });

  console.log(`▸ вдигам сървър на ${BASE}`);
  // detached: npx е обвивка — SIGTERM към нея не стига до внука `next-server`,
  // който остава сирак, заема порта и следващият пуск тества СТАР билд.
  server = spawn(
    "node",
    ["node_modules/next/dist/bin/next", "start", "-p", String(PORT)],
    {
      env,
      stdio: "pipe",
      detached: true,
    },
  );
  server.stdout.on(
    "data",
    (b) => process.env.TEST_VERBOSE && process.stdout.write(b),
  );
  server.stderr.on("data", (b) => process.stderr.write(b));

  const scadenza = Date.now() + 60_000;
  for (;;) {
    if (Date.now() > scadenza) throw new Error("сървърът не се вдигна за 60 s");
    try {
      const r = await fetch(`${BASE}/login`);
      if (r.ok) break;
    } catch {
      /* още не слуша */
    }
    await sleep(500);
  }
  console.log("▸ сървърът е готов — пускам тестовете\n");

  const test = spawn(
    "npx",
    [
      "tsx",
      "--test",
      // Един файл наведнъж, когато се разследва провал: `TEST_SOLO=sla-scadenzario-conservazione`.
      process.env.TEST_SOLO
        ? `tests/integration/${process.env.TEST_SOLO}.int.test.ts`
        : "tests/integration/*.int.test.ts",
    ],
    { env: { ...env, TEST_BASE_URL: BASE }, stdio: "inherit" },
  );
  const codice = await new Promise((res) => test.on("close", res));

  await fermaServer();
  psql(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  process.exit(codice ?? 1);
}

for (const segnale of ["SIGINT", "SIGTERM"]) {
  process.on(segnale, async () => {
    await fermaServer();
    process.exit(130);
  });
}

main().catch(async (e) => {
  console.error("✗ интеграционният слой се провали:", e.message);
  await fermaServer();
  process.exit(1);
});
