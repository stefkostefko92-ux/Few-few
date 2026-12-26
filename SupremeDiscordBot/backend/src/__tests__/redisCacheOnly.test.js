// backend/src/__tests__/redisCacheOnly.test.js
// 3.18.0 · К6 (CC6) — Redis е САМО кеш (docs/AGENCY_REMOVAL_SPEC.md, К6.1).
//
// ЗАЩО: формите в процес и броячите живеят в Redis. С `--appendonly yes` на постоянен том те
// стигаха до диска и оставаха там, докато AOF-ът се пренапише; Политиката не го казваше.
// Решение на собственика (17.12.2026): кеш без диск + еднократно триене на старите файлове
// при деплоя.
//
// Тестът чете YAML-а като текст БЕЗ коментарите: коментар, който споменава `--save ""`
// или „appendonly“, не е настройка (в днешния файл коментарът дори казва обратното).
// Изпълнява се върху ефективния текст на услугата `redis`, не върху един ред.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const raw = readFileSync(join(ROOT, "docker-compose.yml"), "utf8");

// Без YAML коментари (ред или край на ред; `#` вътре в кавички тук не се ползва).
const live = raw
  .split("\n")
  .map((l) => l.replace(/(^|\s)#.*$/, "$1"))
  .join("\n");

/** Текстът на услугата `redis` (от „  redis:“ до следващата услуга на ниво 2). */
function redisBlock() {
  const lines = live.split("\n");
  const start = lines.findIndex((l) => /^ {2}redis:\s*$/.test(l));
  expect(start, "услугата redis липсва в docker-compose.yml").toBeGreaterThan(-1);
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {2}[A-Za-z0-9_-]+:\s*$/.test(lines[i]) || /^\S/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out.join("\n");
}

// Сгъва `command:`/`entrypoint:` блоковете (`>`, `|`, списъци) в един ред за регекс.
const flat = (s) => s.replace(/\s+/g, " ");

describe("К6.1 — Redis без диск (docker-compose.yml, услуга redis)", () => {
  it("К6.1: `--appendonly no`, и никъде `--appendonly yes`", () => {
    const b = flat(redisBlock());
    expect(b).toMatch(/--appendonly\s+no\b/);
    expect(b).not.toMatch(/--appendonly\s+yes\b/);
  });

  it('К6.1: `--save ""` — без RDB моментни снимки', () => {
    const b = flat(redisBlock());
    expect(b).toMatch(/--save\s+(""|''|\\"\\")/);
  });

  it("К6.1: преди старта трие /data/appendonlydir, /data/appendonly.aof и /data/dump.rdb", () => {
    const b = flat(redisBlock());
    for (const p of ["/data/appendonlydir", "/data/appendonly.aof", "/data/dump.rdb"]) {
      expect(b, `липсва триене на ${p}`).toContain(p);
    }
    // Триенето е преди сървърът да тръгне — иначе Redis зарежда стария AOF и го пренаписва.
    expect(b).toMatch(/\brm\b[^;&|]*\/data\/appendonlydir/);
    const rmAt = b.search(/\brm\b/);
    const serverAt = b.search(/redis-server/);
    expect(rmAt, "няма `rm`").toBeGreaterThan(-1);
    expect(serverAt, "няма redis-server").toBeGreaterThan(-1);
    expect(rmAt).toBeLessThan(serverAt);
  });

  it("К6.1: сървърът тръгва през docker-entrypoint.sh (за да падне до потребителя redis)", () => {
    const b = flat(redisBlock());
    expect(b).toMatch(/docker-entrypoint\.sh\s+redis-server/);
    // Без `exec redis-server` директно от shell-а: тогава процесът остава root и
    // работи върху файлове с чужд собственик.
    expect(b).not.toMatch(/exec\s+redis-server/);
  });

  it("К6.1: паролата остава в средата — не се интерполира в argv на compose", () => {
    const b = redisBlock();
    const envPart = b.slice(b.search(/^\s*environment:/m));
    expect(envPart).toMatch(/REDIS_PASSWORD:\s*\$\{REDIS_PASSWORD:\?/);
    // command/entrypoint четат паролата от средата на контейнера ($$REDIS_PASSWORD),
    // не я вграждат при `docker compose config` (${REDIS_PASSWORD...}).
    const cmdPart = b.slice(0, b.search(/^\s*environment:/m));
    expect(cmdPart).not.toMatch(/\$\{REDIS_PASSWORD/);
    expect(flat(cmdPart)).toMatch(/--requirepass\s+"?\$\$\{?REDIS_PASSWORD\}?"?/);
  });

  it("К6.1: ограничението на паметта и политиката за изхвърляне остават (регресия при пренаписване на command)", () => {
    const b = flat(redisBlock());
    expect(b).toMatch(/--maxmemory\s+128mb/);
    expect(b).toMatch(/--maxmemory-policy\s+allkeys-lru/);
  });

  it("К6.1: коментарът „appendonly пази състоянието“ е сменен", () => {
    expect(raw).not.toMatch(/appendonly пази състоянието/);
  });
});
