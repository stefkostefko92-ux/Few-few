// backend/src/lib/discordHttp.js
// К13: единствената входна точка за HTTP заявки на backend-а към discord.com.
//
// Discord изисква клиентът да се представя с `User-Agent: DiscordBot ($url, $версия)`;
// липсващ или невалиден може да бъде блокиран с Cloudflare грешка. Axios по
// подразбиране праща `axios/<версия>`, затова всички наши повиквания към Discord
// минават през `discordAxios`. Глобалният axios остава недокоснат.
import axios from "axios";
import { readFileSync } from "node:fs";

function readVersion() {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
    return String(pkg.version || "0.0.0");
  } catch {
    return "0.0.0";
  }
}

const SITE_URL = (process.env.FRONTEND_URL || "https://supremebot.carbonstealth.eu").trim();

export const DISCORD_USER_AGENT = `DiscordBot (${SITE_URL}, ${readVersion()})`;

// Заглавката на извикващия има предимство; иначе се слага нашата.
function withUa(config = {}) {
  return { ...config, headers: { "User-Agent": DISCORD_USER_AGENT, ...(config.headers || {}) } };
}

function makeClient() {
  if (typeof axios.create === "function") {
    return axios.create({ headers: { "User-Agent": DISCORD_USER_AGENT } });
  }
  // Резервен път (напр. подменен axios без `create`): тънка обвивка със същата заглавка.
  const fn = (config) => axios(withUa(config));
  fn.get = (url, config) => axios.get(url, withUa(config));
  fn.post = (url, data, config) => axios.post(url, data, withUa(config));
  fn.request = (config) => axios.request(withUa(config));
  return fn;
}

export const discordAxios = makeClient();
