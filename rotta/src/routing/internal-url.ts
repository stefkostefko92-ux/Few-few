/**
 * OSRM е само във вътрешната мрежа (SPEC инв. 83): към него отиват координатите на шофьорите, затова адрес извън
 * нашата мрежа би бил трансфер към трета страна. Приема се само:
 * - име без точка (услугата в Docker мрежата, напр. `osrm`);
 * - `localhost` или име, завършващо на `.internal`;
 * - частен или loopback IPv4 (10/8, 172.16/12, 192.168/16, 127/8);
 * - loopback или уникален локален IPv6 (::1, fc00::/7).
 * Без 0.0.0.0, link-local (169.254/16 — метаданните на облаците) и споделеното пространство (100.64/10).
 */

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

function privateIpv4(host: string): boolean | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function privateIpv6(host: string): boolean | null {
  if (!host.startsWith('[') || !host.endsWith(']')) return null;
  const ip = host.slice(1, -1).toLowerCase();
  return ip === '::1' || /^f[cd][0-9a-f]{2}:/.test(ip);
}

export function isInternalUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  const v4 = privateIpv4(host);
  if (v4 !== null) return v4;
  const v6 = privateIpv6(host);
  if (v6 !== null) return v6;
  if (host === 'localhost') return true;
  const labels = host.split('.');
  if (labels.length === 1) return LABEL.test(host) && !/^\d+$/.test(host);
  return labels.at(-1) === 'internal' && labels.every((l) => LABEL.test(l));
}
