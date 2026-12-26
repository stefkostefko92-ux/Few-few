import { scrub } from '../admin/integration-checks.js';
import type { PeppolSettings } from '../admin/integrations.js';
import { AccessPointError, type AccessPoint, type EnrollInput } from './access-point.js';
import { AP_BAD_CREDENTIALS, AP_NO_RESPONSE, AP_NO_TOKEN, AP_TOO_LARGE } from '../system-text.js';

/** Таванът на изтеглен документ — като на качен файл във „Входящи“. */
const MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024;

/**
 * eConnect PSB (Procurement Service Bus) — сертифицирана точка за достъп и SMP в списъка на OpenPeppol.
 * По документацията им (econnect.eu/en/docs/developers, прочетена 13.11.2026): OAuth2 client credentials
 * към identity (`/connect/token`, scope `ap`, токен за 1 час), Bearer към PSB; изпращане
 * `POST /api/v1/{partyId}/salesInvoice/send` с UBL тялото и `X-EConnect-DocumentId` (повторение → 409);
 * проверка на получател `POST /api/v1/{partyId}/salesInvoice/queryRecipientParty`; регистрация
 * `PUT /api/v1-beta/{partyId}/enroll` (роля ApManager); изтегляне
 * `GET /api/v1/{partyId}/purchaseInvoice/{documentId}/download`. Формата на регистрацията е потвърдена
 * само по описанието — първата проба в acceptance я сверява (грешката на доставчика се показва в панела).
 */
export const ECONNECT_HOSTS = {
  acceptance: {
    api: 'https://accp-psb.econnect.eu',
    identity: 'https://accp-identity.econnect.eu',
  },
  production: { api: 'https://psb.econnect.eu', identity: 'https://identity.econnect.eu' },
} as const;

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 20_000;
/** Документите, които точката за достъп приема и предлага: фактура и кредитно известие (BIS Billing 3). */
export const HOOK_TOPICS = [
  'InvoiceReceived',
  'InvoiceReceivedError',
  'InvoiceSent',
  'InvoiceSentRetry',
  'InvoiceSentError',
] as const;

/** Регистрацията на получател — единственото място с формата на заявката (за сверка в acceptance). */
export function enrollBody(input: EnrollInput) {
  return {
    services: [
      {
        name: 'peppolService',
        isActive: true,
        config: {
          businessCard: {
            names: { values: [{ value: input.name }], state: 'on' },
            address: { value: input.address, state: 'on' },
            countryCode: { value: input.countryCode, state: 'on' },
            state: 'on',
          },
          capabilities: {
            invoices: { state: 'on' },
            orders: { state: 'off' },
            reviews: { state: 'on' },
          },
        },
      },
    ],
    hooks: [{ name: 'fakturist', action: input.hookUrl, topics: [...HOOK_TOPICS], isActive: true }],
  };
}

export class EConnectAccessPoint implements AccessPoint {
  private token: { value: string; until: number } | null = null;

  constructor(
    private readonly settings: PeppolSettings,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private get hosts() {
    return ECONNECT_HOSTS[this.settings.environment];
  }

  private fail(error: unknown): never {
    if (error instanceof AccessPointError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new AccessPointError('network', scrub(message, [this.settings.clientSecret]));
  }

  /** Токенът — пазен до минута преди изтичането. */
  private async bearer(): Promise<string> {
    if (this.token && this.token.until > this.now()) return this.token.value;
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.hosts.identity}/connect/token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.settings.clientId,
          client_secret: this.settings.clientSecret,
          scope: 'ap',
        }).toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.fail(error);
    }
    if (response.status === 400 || response.status === 401) {
      await response.body?.cancel();
      throw new AccessPointError('unauthorized', AP_BAD_CREDENTIALS, response.status);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new AccessPointError(
        'rejected',
        `eConnect identity HTTP ${response.status}`,
        response.status,
      );
    }
    const body = (await response.json().catch(() => null)) as {
      access_token?: unknown;
      expires_in?: unknown;
    } | null;
    if (!body || typeof body.access_token !== 'string' || !body.access_token) {
      // Страница за поддръжка вместо токен: временна грешка на доставчика, не лош документ.
      throw new AccessPointError('network', AP_NO_TOKEN);
    }
    const seconds =
      typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 3600;
    this.token = { value: body.access_token, until: this.now() + (seconds - 60) * 1000 };
    return body.access_token;
  }

  /** Заявка към PSB; връща отговора (тялото — за извикващия). 401 → нов токен веднъж. */
  private async call(
    method: string,
    path: string,
    init: { body?: string; headers?: Record<string, string> } = {},
    retried = false,
  ): Promise<Response> {
    const token = await this.bearer();
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.hosts.api}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...init.headers },
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.fail(error);
    }
    if (response.status === 401 && !retried) {
      await response.body?.cancel();
      this.token = null;
      return this.call(method, path, init, true);
    }
    return response;
  }

  /**
   * Грешката на доставчика: тайните се маскират върху целия отговор и чак после се реже — иначе тайна на
   * границата на рязането оцелява наполовина. `secrets` — допълнителни (тайната на известията при enroll).
   */
  private async rejectFrom(
    response: Response,
    what: string,
    secrets: readonly string[] = [],
  ): Promise<never> {
    const text = (await response.text().catch(() => '')).slice(0, 4000);
    const code = response.status === 401 || response.status === 403 ? 'unauthorized' : 'rejected';
    throw new AccessPointError(
      code,
      scrub(`${what}: HTTP ${response.status}${text ? ` — ${text}` : ''}`, [
        this.settings.clientSecret,
        ...secrets,
      ]),
      response.status,
    );
  }

  async check(): Promise<void> {
    const response = await this.call('GET', '/api/v1/me', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) await this.rejectFrom(response, 'eConnect /me');
    await response.body?.cancel();
  }

  async send(input: { senderPartyId: string; documentId: string; ubl: string }) {
    const response = await this.call(
      'POST',
      `/api/v1/${encodeURIComponent(input.senderPartyId)}/salesInvoice/send`,
      {
        body: input.ubl,
        headers: {
          'Content-Type': 'application/xml',
          Accept: 'application/json',
          'X-EConnect-DocumentId': input.documentId,
        },
      },
    );
    if (response.status === 409) {
      await response.body?.cancel();
      return { alreadyAccepted: true };
    }
    if (!response.ok) await this.rejectFrom(response, 'eConnect send');
    await response.body?.cancel();
    return { alreadyAccepted: false };
  }

  async canReceive(input: { senderPartyId: string; receiverPartyId: string }) {
    const response = await this.call(
      'POST',
      `/api/v1/${encodeURIComponent(input.senderPartyId)}/salesInvoice/queryRecipientParty`,
      {
        body: JSON.stringify([input.receiverPartyId]),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      },
    );
    if (response.status === 404) {
      await response.body?.cancel();
      return false;
    }
    if (!response.ok) await this.rejectFrom(response, 'eConnect queryRecipientParty');
    const body: unknown = await response.json().catch(() => null);
    return recipientVerdict(body, input.receiverPartyId);
  }

  async enroll(input: EnrollInput): Promise<void> {
    const response = await this.call(
      'PUT',
      `/api/v1-beta/${encodeURIComponent(input.partyId)}/enroll`,
      {
        body: JSON.stringify(enrollBody(input)),
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      },
    );
    if (!response.ok) {
      // Адресът на известието носи тайната след „#“ — доставчикът може да го повтори в грешката.
      const hookSecret = input.hookUrl.split('#')[1] ?? '';
      await this.rejectFrom(response, 'eConnect enroll', [hookSecret]);
    }
    await response.body?.cancel();
  }

  async unenroll(partyId: string): Promise<void> {
    const response = await this.call(
      'DELETE',
      `/api/v1-beta/${encodeURIComponent(partyId)}/enroll`,
    );
    if (!response.ok && response.status !== 404)
      await this.rejectFrom(response, 'eConnect unenroll');
    await response.body?.cancel();
  }

  async download(input: { partyId: string; documentId: string }): Promise<string> {
    const response = await this.call(
      'GET',
      `/api/v1/${encodeURIComponent(input.partyId)}/purchaseInvoice/${encodeURIComponent(input.documentId)}/download`,
      { headers: { Accept: 'application/xml' } },
    );
    if (!response.ok) await this.rejectFrom(response, 'eConnect download');
    // Размерът е в байтове (кирилицата е 2 байта в UTF-8); обявен по-голям — без да се чете в паметта.
    const declared = Number(response.headers.get('content-length') ?? NaN);
    if (Number.isFinite(declared) && declared > MAX_DOWNLOAD_BYTES) {
      await response.body?.cancel();
      throw new AccessPointError('invalidResponse', AP_TOO_LARGE);
    }
    const body = Buffer.from(await response.arrayBuffer());
    if (body.byteLength > MAX_DOWNLOAD_BYTES) {
      throw new AccessPointError('invalidResponse', AP_TOO_LARGE);
    }
    const text = body.toString('utf8');
    // Страница на прокси или поддръжка с код 200 не е документът: временна грешка, иначе известието би се
    // отбелязало като обработено и фактурата би се загубила.
    if (/^\s*<(?:!doctype\s+)?html[\s>]/i.test(text.slice(0, 200).replace(/^\uFEFF/, ''))) {
      throw new AccessPointError('network', AP_NO_RESPONSE);
    }
    return text;
  }
}

/**
 * Отговорът на queryRecipientParty не е описан подробно публично: приема се масив или обект със запис
 * за получателя; `true` само при изрично положителен запис, `false` при изрично отрицателен, иначе null.
 */
export function recipientVerdict(body: unknown, partyId: string): boolean | null {
  const rows = Array.isArray(body)
    ? body
    : body && typeof body === 'object' && Array.isArray((body as { parties?: unknown }).parties)
      ? (body as { parties: unknown[] }).parties
      : [];
  const id = partyId.toLowerCase();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const rowId = [record['partyId'], record['id'], record['identifier']].find(
      (v): v is string => typeof v === 'string',
    );
    if (rowId && rowId.toLowerCase() !== id) continue;
    for (const key of ['canReceive', 'isRegistered', 'found', 'reachable']) {
      if (typeof record[key] === 'boolean') return record[key] as boolean;
    }
  }
  return null;
}
