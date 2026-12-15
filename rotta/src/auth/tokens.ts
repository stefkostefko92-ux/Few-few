import { SignJWT, jwtVerify } from 'jose';

/**
 * Два вида токени с различни аудитории и различни тайни (H1): офисът (бисквитка, 12 ч) и устройството
 * (Bearer, 15 мин). Отделен краткотраен токен за втория фактор (5 мин).
 */

const ISSUER = 'rotta';
export const OFFICE_SESSION_HOURS = 12;
export const DEVICE_ACCESS_MINUTES = 15;
const key = (secret: string): Uint8Array => new TextEncoder().encode(secret);

export interface OfficeClaims {
  userId: string;
  /** Активната фирма; null за платформен админ преди избор на фирма. */
  companyId: string | null;
  sessionVersion: number;
  /** Версията на членството (или 0 за платформен админ). */
  membershipVersion: number;
  /** Сесията е минала през втория фактор (TOTP). Без него ролите от TOTP_ROLES не важат. */
  secondFactor: boolean;
}

export interface DeviceClaims {
  deviceId: string;
  companyId: string;
  driverId: string;
}

export function signOffice(c: OfficeClaims, secret: string): Promise<string> {
  return new SignJWT({
    cid: c.companyId,
    sv: c.sessionVersion,
    mv: c.membershipVersion,
    tf: c.secondFactor,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience('office')
    .setSubject(c.userId)
    .setIssuedAt()
    .setExpirationTime(`${OFFICE_SESSION_HOURS}h`)
    .sign(key(secret));
}

export async function verifyOffice(token: string, secret: string): Promise<OfficeClaims | null> {
  try {
    const { payload: p } = await jwtVerify(token, key(secret), {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: 'office',
      requiredClaims: ['exp', 'sub'],
    });
    if (typeof p.sub !== 'string' || typeof p.sv !== 'number' || typeof p.mv !== 'number') {
      return null;
    }
    const cid = p.cid;
    if (cid !== null && typeof cid !== 'string') return null;
    // Стар токен без `tf` е без втори фактор: ролите с TOTP искат нов вход (fail closed).
    return {
      userId: p.sub,
      companyId: cid,
      sessionVersion: p.sv,
      membershipVersion: p.mv,
      secondFactor: p.tf === true,
    };
  } catch {
    return null;
  }
}

export function signDevice(c: DeviceClaims, secret: string): Promise<string> {
  return new SignJWT({ cid: c.companyId, drv: c.driverId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience('device')
    .setSubject(c.deviceId)
    .setIssuedAt()
    .setExpirationTime(`${DEVICE_ACCESS_MINUTES}m`)
    .sign(key(secret));
}

export async function verifyDevice(token: string, secret: string): Promise<DeviceClaims | null> {
  try {
    const { payload: p } = await jwtVerify(token, key(secret), {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: 'device',
      requiredClaims: ['exp', 'sub'],
    });
    if (typeof p.sub !== 'string' || typeof p.cid !== 'string' || typeof p.drv !== 'string') {
      return null;
    }
    return { deviceId: p.sub, companyId: p.cid, driverId: p.drv };
  } catch {
    return null;
  }
}

/** Токенът между паролата и TOTP: само userId и избраната фирма, 5 мин. */
export function signChallenge(
  userId: string,
  companyId: string | null,
  secret: string,
): Promise<string> {
  return new SignJWT({ cid: companyId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setAudience('totp')
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(key(secret));
}

export async function verifyChallenge(
  token: string,
  secret: string,
): Promise<{ userId: string; companyId: string | null } | null> {
  try {
    const { payload: p } = await jwtVerify(token, key(secret), {
      algorithms: ['HS256'],
      issuer: ISSUER,
      audience: 'totp',
      requiredClaims: ['exp', 'sub'],
    });
    if (typeof p.sub !== 'string') return null;
    const cid = p.cid;
    if (cid !== null && typeof cid !== 'string') return null;
    return { userId: p.sub, companyId: cid };
  } catch {
    return null;
  }
}
