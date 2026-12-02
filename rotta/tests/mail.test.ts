import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import {
  createServer as createNetServer,
  type Server,
  type Socket,
  type AddressInfo,
} from 'node:net';
import { createServer as createTlsServer } from 'node:tls';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { smtpMailer, type SmtpConfig } from '../src/mail/smtp.js';

/** SMTP на Brevo (SPEC инв. 56, 63): шифровано, с удостоверяване, PDF, Message-ID от ключа, без адрес в грешката. */

interface Session {
  auth: string[];
  from: string;
  to: string[];
  data: string;
}

/** Достатъчно SMTP за nodemailer: EHLO, AUTH PLAIN/LOGIN, MAIL, RCPT, DATA, QUIT. */
function speak(socket: Socket, sessions: Session[], authOk: boolean): void {
  const s: Session = { auth: [], from: '', to: [], data: '' };
  sessions.push(s);
  let buf = '';
  let inData = false;
  let login = 0;
  const say = (line: string) => socket.write(`${line}\r\n`);
  say('220 fake.smtp ESMTP');
  socket.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8');
    while (true) {
      if (inData) {
        const end = buf.indexOf('\r\n.\r\n');
        if (end < 0) return;
        s.data = buf.slice(0, end);
        buf = buf.slice(end + 5);
        inData = false;
        say('250 2.0.0 queued');
        continue;
      }
      const nl = buf.indexOf('\r\n');
      if (nl < 0) return;
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 2);
      const cmd = line.toUpperCase();
      if (login > 0) {
        s.auth.push(Buffer.from(line, 'base64').toString('utf8'));
        if (login === 1) {
          login = 2;
          say('334 UGFzc3dvcmQ6');
        } else {
          login = 0;
          say(authOk ? '235 2.7.0 ok' : '535 5.7.8 bad credentials');
        }
      } else if (cmd.startsWith('EHLO') || cmd.startsWith('HELO')) {
        say('250-fake.smtp');
        say('250 AUTH PLAIN LOGIN');
      } else if (cmd.startsWith('AUTH PLAIN')) {
        s.auth.push(Buffer.from(line.slice(11), 'base64').toString('utf8'));
        say(authOk ? '235 2.7.0 ok' : '535 5.7.8 bad credentials');
      } else if (cmd.startsWith('AUTH LOGIN')) {
        login = 1;
        say('334 VXNlcm5hbWU6');
      } else if (cmd.startsWith('MAIL FROM')) {
        s.from = line;
        say('250 ok');
      } else if (cmd.startsWith('RCPT TO')) {
        s.to.push(line);
        say('250 ok');
      } else if (cmd === 'DATA') {
        inData = true;
        say('354 go');
      } else if (cmd === 'STARTTLS') {
        // This fake has no STARTTLS — as a server that would carry the key in clear.
        say('502 5.5.1 not supported');
      } else if (cmd === 'QUIT') {
        say('221 bye');
        socket.end();
      } else {
        say('250 ok');
      }
    }
  });
}

let tlsServer: Server;
let plainServer: Server;
let tlsPort = 0;
let plainPort = 0;
const sessions: Session[] = [];
let authOk = true;

before(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rotta-smtp-'));
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=localhost',
      '-keyout',
      join(dir, 'key.pem'),
      '-out',
      join(dir, 'cert.pem'),
    ],
    { stdio: 'ignore' },
  );
  tlsServer = createTlsServer(
    { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) },
    (socket) => speak(socket, sessions, authOk),
  );
  plainServer = createNetServer((socket) => speak(socket, sessions, authOk));
  await new Promise<void>((r) => tlsServer.listen(0, '127.0.0.1', () => r()));
  await new Promise<void>((r) => plainServer.listen(0, '127.0.0.1', () => r()));
  tlsPort = (tlsServer.address() as AddressInfo).port;
  plainPort = (plainServer.address() as AddressInfo).port;
});
after(() => {
  tlsServer.close();
  plainServer.close();
});

const cfg = (port: SmtpConfig['port']): SmtpConfig => ({
  host: '127.0.0.1',
  port,
  user: '9a1b2c001@smtp-brevo.com',
  pass: 'xsmtpsib-secret',
  from: { email: 'pod@rotta.invalid', name: 'Rotta' },
});

test('по TLS: удостоверяване, подател, получател, PDF и Message-ID от ключа', async () => {
  const mailer = smtpMailer(cfg(465), { tlsRejectUnauthorized: false, connectPort: tlsPort });
  await mailer.send({
    to: 'ufficio@cliente.invalid',
    fromName: 'Trasporti Esempio Srl via Rotta',
    subject: 'Prova di consegna',
    text: 'In allegato la prova di consegna.',
    attachments: [{ name: 'POD.pdf', content: Buffer.from('%PDF-1.7') }],
    idempotencyKey: 'pod-1-0',
  });
  const s = sessions.at(-1)!;
  assert.ok(s.auth.join('|').includes('9a1b2c001@smtp-brevo.com'), 'потребителят');
  assert.ok(s.auth.join('|').includes('xsmtpsib-secret'), 'ключът');
  assert.match(s.from, /<pod@rotta\.invalid>/);
  assert.deepEqual(s.to, ['RCPT TO:<ufficio@cliente.invalid>']);
  assert.match(s.data, /Message-ID: <pod-1-0@rotta\.invalid>/i);
  assert.match(s.data, /filename=POD\.pdf/);
  assert.match(s.data, /Trasporti Esempio Srl via Rotta/);
});

test('на 2525 без STARTTLS писмо не тръгва — никога без шифроване', async () => {
  const mailer = smtpMailer(cfg(2525), { connectPort: plainPort });
  const before = sessions.length;
  await assert.rejects(
    mailer.send({ to: 'segreto@cliente.invalid', subject: 's', text: 't' }),
    (e: Error) => e.message === 'SMTP_TLS',
  );
  assert.equal(sessions.at(-1)!.auth.length, 0, 'ключът не тръгва по нешифрована връзка');
  assert.ok(sessions.length > before);
});

test('грешен ключ: кодът SMTP_AUTH, без адреса на получателя', async () => {
  authOk = false;
  try {
    const mailer = smtpMailer(cfg(465), { tlsRejectUnauthorized: false, connectPort: tlsPort });
    await assert.rejects(
      mailer.send({ to: 'segreto@cliente.invalid', subject: 's', text: 't' }),
      (e: Error) => e.message === 'SMTP_AUTH' && !e.message.includes('segreto'),
    );
  } finally {
    authOk = true;
  }
});
