import { X509Certificate, constants, createHash, verify as verifySignature } from 'node:crypto';
import {
  DerError,
  children,
  octets,
  oid,
  readNode,
  text,
  time,
  value,
  whole,
  type Node,
} from './der.js';

/**
 * Подписите, вградени в PDF (PAdES / adbe.pkcs7.detached — КЕП от B-Trust, Evrotrust, InfoNotary,
 * StampIT и др.), като СИГНАЛ за проверяващия (SPEC 104): кой е подписал, за коя фирма (NTRBG-ЕИК в
 * сертификата), кога, дали подписът е математически верен и дали обхваща целия файл (нищо дописано
 * след него). НЕ проверява веригата до списъка на доверените доставчици и отмяната — това е в Adobe
 * Acrobat Reader при проверяващия. ЕГН от сертификата (serialNumber „PNOBG-…“) не излиза: само видът.
 *
 * Входът е недоверен файл: търсим само `/ByteRange [...]` и `/Contents <hex>` в суровите байтове, със
 * сверка на всяка граница; нищо не се изпълнява и не се декомпресира.
 */
export type PdfSignature = {
  /** Успяхме ли да разчетем подписа (CMS) изобщо. */
  readable: boolean;
  signerName: string | null;
  organization: string | null;
  /** ЕИК от `organizationIdentifier` = „NTRBG-<ЕИК>“ (сертификат на представител на фирма). */
  organizationEik: string | null;
  /** Само видът на личния идентификатор („PNOBG“, „IDCBG“…), никога самият номер. */
  personalIdKind: string | null;
  issuer: string | null;
  /** Издателят е самият подписващ (самоподписан сертификат) — не е КЕП (Разбивача, Б2). */
  selfSigned: boolean | null;
  /** Времето на подписа от подписаните атрибути (ISO), ако го има. */
  signedAt: string | null;
  /** Сертификатът е бил валиден към времето на подписа (без проверка на отмяна). */
  certValidAtSigning: boolean | null;
  /** Отпечатъкът на подписаното съдържание съвпада (файлът не е променян в подписаните байтове). */
  digestOk: boolean;
  /** Подписът се проверява с публичния ключ на сертификата. */
  signatureOk: boolean;
  /** Подписаните байтове стигат до края на файла — нищо не е дописано след подписа. */
  coversWholeFile: boolean;
};

export type PdfSignatureReport = {
  problem?: 'notPdf' | 'noSignature';
  signatures: PdfSignature[];
};

const MAX_SIGNATURES = 5;
const MAX_CONTENTS_HEX = 2 * 256 * 1024;

const OID = {
  signedData: '1.2.840.113549.1.7.2',
  messageDigest: '1.2.840.113549.1.9.4',
  signingTime: '1.2.840.113549.1.9.5',
  commonName: '2.5.4.3',
  serialNumber: '2.5.4.5',
  organization: '2.5.4.10',
  organizationIdentifier: '2.5.4.97',
  rsaPss: '1.2.840.113549.1.1.10',
} as const;

const DIGESTS: Record<string, string> = {
  '1.3.14.3.2.26': 'sha1',
  '2.16.840.1.101.3.4.2.1': 'sha256',
  '2.16.840.1.101.3.4.2.2': 'sha384',
  '2.16.840.1.101.3.4.2.3': 'sha512',
};

const empty = (): PdfSignature => ({
  readable: false,
  signerName: null,
  organization: null,
  organizationEik: null,
  personalIdKind: null,
  issuer: null,
  selfSigned: null,
  signedAt: null,
  certValidAtSigning: null,
  digestOk: false,
  signatureOk: false,
  coversWholeFile: false,
});

export function analyzePdfSignatures(file: Buffer): PdfSignatureReport {
  if (file.subarray(0, 5).toString('latin1') !== '%PDF-')
    return { problem: 'notPdf', signatures: [] };
  const raw = file.toString('latin1');
  const pattern = /\/ByteRange\s*\[\s*(\d{1,12})\s+(\d{1,12})\s+(\d{1,12})\s+(\d{1,12})\s*\]/g;
  const signatures: PdfSignature[] = [];
  for (const match of raw.matchAll(pattern)) {
    if (signatures.length >= MAX_SIGNATURES) break;
    const range = match.slice(1, 5).map(Number) as [number, number, number, number];
    signatures.push(analyzeOne(file, range));
  }
  if (signatures.length === 0) return { problem: 'noSignature', signatures };
  return { signatures };
}

function analyzeOne(file: Buffer, [a, b, c, d]: [number, number, number, number]): PdfSignature {
  const result = empty();
  // Границите: [a, a+b) и [c, c+d), между тях — `<hex>` на подписа.
  if (a !== 0 || b <= 0 || c <= b || d < 0 || c + d > file.length || c - b - 2 > MAX_CONTENTS_HEX) {
    return result;
  }
  if (file[b] !== 0x3c || file[c - 1] !== 0x3e) return result; // „<“ … „>“
  const hex = file.subarray(b + 1, c - 1).toString('latin1');
  if (!/^[0-9a-fA-F]*$/.test(hex) || hex.length % 2 !== 0) return result;
  const signed = Buffer.concat([file.subarray(a, a + b), file.subarray(c, c + d)]);
  result.coversWholeFile = c + d === file.length;
  try {
    readCms(Buffer.from(hex, 'hex'), signed, result);
  } catch (error) {
    if (!(error instanceof DerError)) {
      // Непознат алгоритъм или ключ — подписът не е разчетен, не е и „верен“.
      result.signatureOk = false;
    }
  }
  return result;
}

function readCms(der: Buffer, signedBytes: Buffer, out: PdfSignature): void {
  const contentInfo = children(readNode(der));
  if (contentInfo.length < 2 || oid(contentInfo[0]!) !== OID.signedData)
    throw new DerError('не е SignedData');
  const signedData = children(children(contentInfo[1]!)[0]!);
  // version, digestAlgorithms, encapContentInfo, [0] certificates?, [1] crls?, signerInfos
  const certificatesNode = signedData.find((node) => node.tag === 0xa0);
  const signerInfos = signedData[signedData.length - 1]!;
  const certificates = certificatesNode
    ? children(certificatesNode)
        .filter((node) => node.tag === 0x30)
        .map((node) => whole(node))
    : [];
  const signerInfo = children(children(signerInfos)[0]!);
  out.readable = true;
  // version, sid, digestAlgorithm, [0] signedAttrs?, signatureAlgorithm, signature, [1]?
  const sid = signerInfo[1]!;
  const digestName = DIGESTS[oid(children(signerInfo[2]!)[0]!)];
  if (!digestName) throw new DerError('непознат отпечатък');
  let index = 3;
  let signedAttrs: Node | null = null;
  if (signerInfo[index]?.tag === 0xa0) signedAttrs = signerInfo[index++]!;
  const signatureAlgorithm = oid(children(signerInfo[index++]!)[0]!);
  const signature = octets(signerInfo[index]!);

  const contentDigest = createHash(digestName).update(signedBytes).digest();
  let toVerify: Buffer = signedBytes;
  if (signedAttrs) {
    for (const attribute of children(signedAttrs)) {
      const [type, values] = children(attribute);
      const first = children(values!)[0]!;
      const kind = oid(type!);
      if (kind === OID.messageDigest) out.digestOk = octets(first).equals(contentDigest);
      if (kind === OID.signingTime) out.signedAt = time(first);
    }
    // Подписва се DER на атрибутите като SET (етикет 0x31), не като [0] IMPLICIT.
    toVerify = Buffer.from(whole(signedAttrs));
    toVerify[0] = 0x31;
  } else {
    out.digestOk = true; // без атрибути подписът е направо върху съдържанието
  }

  const signer = pickSigner(certificates, sid, (cert) =>
    checkSignature(cert, digestName, signatureAlgorithm, toVerify, signature),
  );
  if (!signer) return;
  out.signatureOk = signer.verified;
  const subject = nameOf(signer.der, 'subject');
  const issuer = nameOf(signer.der, 'issuer');
  out.signerName = subject.get(OID.commonName) ?? null;
  out.organization = subject.get(OID.organization) ?? null;
  const orgId = subject.get(OID.organizationIdentifier) ?? '';
  const eik = /^NTRBG-(\d{9}|\d{13})$/.exec(orgId);
  out.organizationEik = eik ? eik[1]! : null;
  const personal = /^([A-Z]{5})-/.exec(subject.get(OID.serialNumber) ?? '');
  out.personalIdKind = personal ? personal[1]! : null;
  out.issuer = issuer.get(OID.organization) ?? issuer.get(OID.commonName) ?? null;
  out.selfSigned = rawName(signer.der, 'issuer').equals(rawName(signer.der, 'subject'));
  if (out.signedAt) {
    const at = Date.parse(out.signedAt);
    const cert = new X509Certificate(signer.der);
    out.certValidAtSigning = at >= Date.parse(cert.validFrom) && at <= Date.parse(cert.validTo);
  }
}

/** Сертификатът на подписващия: по сериен номер от sid, иначе първият, с който подписът се проверява. */
function pickSigner(
  certificates: Buffer[],
  sid: Node,
  check: (cert: X509Certificate) => boolean,
): { der: Buffer; verified: boolean } | null {
  let serial: string | null = null;
  if (sid.tag === 0x30) {
    const parts = children(sid);
    if (parts[1]?.tag === 0x02)
      serial = value(parts[1]).toString('hex').replace(/^0+/, '').toUpperCase();
  }
  let fallback: Buffer | null = null;
  for (const der of certificates) {
    let cert: X509Certificate;
    try {
      cert = new X509Certificate(der);
    } catch {
      continue;
    }
    const matches =
      serial !== null && cert.serialNumber.replace(/^0+/, '').toUpperCase() === serial;
    if (matches || serial === null) {
      if (check(cert)) return { der, verified: true };
      fallback ??= der;
    }
  }
  return fallback ? { der: fallback, verified: false } : null;
}

function checkSignature(
  cert: X509Certificate,
  digestName: string,
  algorithm: string,
  data: Buffer,
  signature: Buffer,
): boolean {
  try {
    const key = cert.publicKey;
    if (key.asymmetricKeyType === 'rsa') {
      const padding =
        algorithm === OID.rsaPss ? constants.RSA_PKCS1_PSS_PADDING : constants.RSA_PKCS1_PADDING;
      return verifySignature(
        digestName,
        data,
        { key, padding, saltLength: constants.RSA_PSS_SALTLEN_AUTO },
        signature,
      );
    }
    if (key.asymmetricKeyType === 'ec') return verifySignature(digestName, data, key, signature);
    return false;
  } catch {
    return false;
  }
}

/** Суровият DER на името — за сравнение издател = субект. */
function rawName(certDer: Buffer, which: 'subject' | 'issuer'): Buffer {
  const tbs = children(children(readNode(certDer))[0]!);
  const offset = tbs[0]!.tag === 0xa0 ? 1 : 0;
  return whole(tbs[offset + (which === 'issuer' ? 2 : 4)]!);
}

/** Полетата на името (subject / issuer) от TBSCertificate — по OID, текстът декодиран. */
function nameOf(certDer: Buffer, which: 'subject' | 'issuer'): Map<string, string> {
  const tbs = children(children(readNode(certDer))[0]!);
  // [0] version? serialNumber signature issuer validity subject …
  const offset = tbs[0]!.tag === 0xa0 ? 1 : 0;
  const name = tbs[offset + (which === 'issuer' ? 2 : 4)]!;
  const out = new Map<string, string>();
  for (const rdn of children(name)) {
    for (const attribute of children(rdn)) {
      const [type, raw] = children(attribute);
      try {
        const key = oid(type!);
        if (!out.has(key)) out.set(key, text(raw!).trim());
      } catch {
        // непознат вид текст — пропускаме полето
      }
    }
  }
  return out;
}
