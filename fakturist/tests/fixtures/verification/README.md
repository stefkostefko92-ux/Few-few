# Тестови PDF-и с вграден подпис (SPEC 104)

Направени с `node tests/fixtures/verification/make.mjs tests/fixtures/verification` (иска `openssl` в PATH;
пуска се само при нужда от нови файлове — тестовете ползват готовите). Сертификатите са измислени и
самоподписани, ключовете се създават във временната папка и НЕ се пазят:

- субект: `CN=Иван Тестов Петров`, `O=Пекарна Зора ЕООД`, `organizationIdentifier=NTRBG-131063188`
  (тестовият ЕИК от кода), `serialNumber=PNOBG-0000000000` (измислен — проверява, че номерът не излиза);
- `signed-rsa.pdf` (RSA 2048, SHA-256) и `signed-ec.pdf` (ECDSA P-256) — `adbe.pkcs7.detached` с подписани
  атрибути, както ги прави `openssl cms -sign`;
- `signed-tampered.pdf` — променен байт в подписаната част;
- `signed-appended.pdf` — ред, дописан след подписа;
- `unsigned.pdf` — PDF без подпис.
