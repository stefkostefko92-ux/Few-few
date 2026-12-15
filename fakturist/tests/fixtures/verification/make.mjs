// Прави тестови PDF-и с вграден CMS подпис (PAdES-подобен, adbe.pkcs7.detached) с измислен сертификат.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const out = process.argv[2];
mkdirSync(out, { recursive: true });
// Ключовете и междинните файлове — само във временна папка, изтрита накрая.
const work = mkdtempSync(join(tmpdir(), 'fkt-sig-'));
const sh = (args, input) =>
  execFileSync('openssl', args, { input, cwd: work, stdio: ['pipe', 'pipe', 'pipe'] });
function makeCert(kind) {
  const key = `${kind}-key.pem`,
    cert = `${kind}-cert.pem`;
  if (kind === 'rsa')
    sh(['genpkey', '-algorithm', 'RSA', '-pkeyopt', 'rsa_keygen_bits:2048', '-out', key]);
  else sh(['genpkey', '-algorithm', 'EC', '-pkeyopt', 'ec_paramgen_curve:P-256', '-out', key]);
  // Тестов „квалифициран“ сертификат: име, PNOBG (измислено ЕГН), NTRBG-ЕИК, издател — тестов.
  sh([
    'req',
    '-new',
    '-x509',
    '-key',
    key,
    '-out',
    cert,
    '-days',
    '3650',
    '-utf8',
    '-subj',
    '/C=BG/O=Пекарна Зора ЕООД/organizationIdentifier=NTRBG-131063188/CN=Иван Тестов Петров/serialNumber=PNOBG-0000000000/GN=Иван/SN=Петров',
    '-set_serial',
    kind === 'rsa' ? '101' : '202',
    '-addext',
    'keyUsage=critical,digitalSignature,nonRepudiation',
  ]);
  return { key, cert };
}
function pdfWithPlaceholder() {
  const SIGLEN = 16384; // hex знаци за подписа
  const objs = [];
  objs.push('<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [5 0 R] /SigFlags 3 >> >>');
  objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objs.push(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Annots [5 0 R] >>',
  );
  const text = 'BT /F1 12 Tf 72 760 Td (Declaration test) Tj ET';
  objs.push(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  objs.push(
    '<< /Type /Annot /Subtype /Widget /FT /Sig /Rect [0 0 0 0] /P 3 0 R /T (Sig1) /V 6 0 R >>',
  );
  objs.push(
    `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [0 BR1_______ BR2_______ BR3_______] /Contents <${'0'.repeat(SIGLEN)}> /M (D:20261128120000+02'00') >>`,
  );
  let pdf = '%PDF-1.7\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf +=
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offsets.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return { pdf: Buffer.from(pdf, 'latin1'), SIGLEN };
}
function sign(kind, name, tamper) {
  const { key, cert } = makeCert(kind);
  let { pdf } = pdfWithPlaceholder();
  let s = pdf.toString('latin1');
  const cStart = s.indexOf('/Contents <') + '/Contents '.length; // на '<'
  const cEnd = s.indexOf('>', cStart) + 1;
  const br = [0, cStart, cEnd, s.length - cEnd];
  // Числата заемат място на BR1..3 — подравняваме с интервали, за да не мърдат отместванията.
  const fmt = (n, w) => String(n).padEnd(w, ' ');
  s = s
    .replace('BR1_______', fmt(br[1], 10))
    .replace('BR2_______', fmt(br[2], 10))
    .replace('BR3_______', fmt(br[3], 10));
  const buf = Buffer.from(s, 'latin1');
  const signed = Buffer.concat([buf.subarray(0, br[1]), buf.subarray(br[2])]);
  writeFileSync(join(work, 'content.bin'), signed);
  const der = sh([
    'cms',
    '-sign',
    '-binary',
    '-outform',
    'DER',
    '-md',
    'sha256',
    '-signer',
    cert,
    '-inkey',
    key,
    '-in',
    'content.bin',
    '-nosmimecap',
  ]);
  const hex = der.toString('hex').padEnd(16384, '0');
  let final = Buffer.from(buf);
  final.write(hex, br[1] + 1, 'latin1');
  if (tamper) {
    const i = final.indexOf('Declaration test');
    final.write('Declaration TEST', i, 'latin1');
  }
  writeFileSync(`${out}/${name}`, final);
}
sign('rsa', 'signed-rsa.pdf', false);
sign('ec', 'signed-ec.pdf', false);
sign('rsa', 'signed-tampered.pdf', true);
// Подписан и после дописан (инкрементална промяна след подписа).
const base = readFileSync(`${out}/signed-rsa.pdf`);
writeFileSync(
  `${out}/signed-appended.pdf`,
  Buffer.concat([base, Buffer.from('% added after signing\n', 'latin1')]),
);
writeFileSync(
  `${out}/unsigned.pdf`,
  Buffer.from(
    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n',
    'latin1',
  ),
);
rmSync(work, { recursive: true, force: true });
console.log('ok');
