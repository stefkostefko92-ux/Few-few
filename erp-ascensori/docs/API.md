# API справочник — ERP Ascensori

Всички маршрути са под `/api`. Форматът е JSON. Автентикацията е през HTTP-only
бисквитки (access token + refresh token), които се слагат от `POST /api/auth/login`.

> **Правилото над всички:** нивото на достъп се проверява **от сървъра** при всяка
> заявка (`richiedeRuolo()` в `src/lib/auth.ts`). Скриването на бутон в UI-а не е
> защита и никога не се брои за такава.

---

## 1. Общи положения

### Нива на достъп

Йерархични, по-ниското число включва правата на по-високото:

| №   | Роля           | Италиански етикет         |
| --- | -------------- | ------------------------- |
| 1   | `MASTER`       | Master                    |
| 2   | `ADMIN`        | Amministratore di sistema |
| 3   | `DIREZIONE`    | Direzione                 |
| 4   | `RESPONSABILE` | Responsabile              |
| 5   | `TECNICO`      | Tecnico                   |
| 6   | `OPERATORE`    | Operatore                 |
| 7   | `CLIENTE`      | Cliente                   |

„Изисква `RESPONSABILE`“ по-долу означава `RESPONSABILE` **или по-високо**
(`DIREZIONE`, `ADMIN`, `MASTER`).

### Изолация по фирма

Всяка заявка се филтрира по `tenantId` на сесията, преди всичко останало. Клиентски
параметър не може да презапише филтъра. Виж [ADR 0004](adr/0004-multi-tenant-obshta-shema.md).

### Кодове на отговор

| Код   | Кога                                                                         |
| ----- | ---------------------------------------------------------------------------- |
| `200` | успех                                                                        |
| `201` | създаден запис                                                               |
| `400` | невалидно тяло (Zod) — `{ "error": "…" }` с италианско съобщение             |
| `401` | липсва / изтекла сесия, грешни данни за вход                                 |
| `402` | изтекъл абонамент на фирмата                                                 |
| `403` | недостатъчно ниво на достъп, деактивирана фирма                              |
| `404` | записът не съществува **или** е на друга фирма (нарочно неразличими)         |
| `409` | конфликт: недопустим преход, дублиран уникален ключ, референциран запис (FK) |
| `423` | заключен акаунт след 5 неуспешни опита                                       |
| `429` | превишен rate limit                                                          |
| `500` | вътрешна грешка (тялото никога не издава детайли)                            |
| `503` | базата не отговаря — с `Retry-After`                                         |

Всеки отговор носи `x-request-id`; същият идентификатор е в сървърния лог, така че
сигнал от потребител се проследява без да се търси „по време“.

### Странициране и търсене (списъчните маршрути)

```
GET /api/<entita>?q=<текст>&page=1&size=50&attivo=true
```

- `q` — търсене без разлика в регистъра по декларираните за entity-то полета;
- `page` (≥1), `size` (1..200, по подразбиране 50);
- `attivo=true|false` — където моделът има такова поле;
- допълнителни филтри само от белия списък на entity-то (напр. `?stato=IN_LAVORO`).

Отговор: `{ "righe": [...], "totale": <брой>, "page": 1, "size": 50 }`.

---

## 2. Автентикация

| Маршрут                        | Метод  | Достъп       | Описание                                                                                                                                                   |
| ------------------------------ | ------ | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/auth/login`              | `POST` | публичен     | `{ email, password }`. Слага бисквитките. 5 неуспеха → блокада 15 мин (`423`). Отговорът при съществуващ акаунт показва оставащите опити.                  |
| `/api/auth/refresh`            | `POST` | бисквитка    | Ротира refresh token-а (старият престава да важи).                                                                                                         |
| `/api/auth/logout`             | `POST` | сесия        | Изтрива бисквитките и нулира refresh token-а в базата.                                                                                                     |
| `/api/me`                      | `GET`  | сесия        | Текущият потребител: id, име, роля, фирма, `passwordScaduta`.                                                                                              |
| `/api/me/password`             | `POST` | сесия        | `{ attuale, nuova }` — собствената парола. Грешна текуща → `403`; политиката като при нулиране; другите сесии падат, тази остава. 5/прозорец.              |
| `/api/cliente/riepilogo`       | `GET`  | само CLIENTE | „Area cliente": импианти, срокове, отворени ордини, издадени фактури на свързания администратор; `{ collegato: false }` без връзка. Вътрешно ниво → `403`. |
| `/api/cliente/fatture/:id/pdf` | `GET`  | само CLIENTE | PDF на СВОЯ издадена фактура; чужда/чернова/непозната → `404`.                                                                                             |

Rate limit при вход е **по акаунт** (`login:<email>`), не по IP — без доверено
прокси IP-то се подправя с хедър, а споделен ключ би позволил на анонимен клиент да
заключи входа за цялата фирма. По IP се пази само много по-висок глобален таван
срещу разпръснат брутфорс.

## 3. Анагрифики (генерична CRUD фабрика)

Еднакъв набор за всяко entity:

```
GET    /api/<entita>          списък (OPERATORE)
POST   /api/<entita>          създаване (OPERATORE)
GET    /api/<entita>/:id      четене (OPERATORE)
PUT    /api/<entita>/:id      редакция (OPERATORE)
DELETE /api/<entita>/:id      изтриване (RESPONSABILE)
```

| Entity           | Търсене по                    | Бележки                                   |
| ---------------- | ----------------------------- | ----------------------------------------- |
| `condomini`      | nome, indirizzo, citta        | връща и брой импианти                     |
| `amministratori` | ragioneSociale, nome, cognome | фискални данни за е-фактура               |
| `dipendenti`     | nome, cognome                 | специализации                             |
| `automezzi`      | targa, marca, modello         | цветен статус по срокове                  |
| `cottimisti`     | ragioneSociale, nome          | външни изпълнители                        |
| `squadre`        | nome                          |                                           |
| `impianti`       | matricola, marca, modello     | ядрото на домейна                         |
| `impianti-media` | —                             | прикачени файлове към импиант             |
| `scadenze`       | —                             | срокове по закон                          |
| `assegnazioni`   | —                             | писане от `RESPONSABILE`                  |
| `articoli`       | codice, descrizione           | **`giacenza` не се пише тук**             |
| `fornitori`      | ragioneSociale, partitaIva    | запис `RESPONSABILE`; деактивиране        |
| `documenti`      | titolo                        | документи по обект                        |
| `tenants`        | slug, ragioneSociale          | четене/писане `ADMIN`, изтриване `MASTER` |

**Изтриването на референциран запис връща `409`, не `500`** — базата го пази с FK.
Правилното действие е деактивиране (`attivo: false`), не изтриване. Издадена фактура
не се трие никога — сторнира се.

## 4. Активен цикъл

### Preventivi

| Маршрут                            | Метод                | Достъп                   | Описание                           |
| ---------------------------------- | -------------------- | ------------------------ | ---------------------------------- |
| `/api/preventivi`                  | `GET`/`POST`         | OPERATORE                |                                    |
| `/api/preventivi/:id`              | `GET`/`PUT`/`DELETE` | OPERATORE / RESPONSABILE |                                    |
| `/api/preventivi/:id/voci`         | `GET`/`POST`         | OPERATORE                | редове; тоталите се преизчисляват  |
| `/api/preventivi/:id/voci/:voceId` | `PUT`/`DELETE`       | OPERATORE                |                                    |
| `/api/preventivi/:id/stato`        | `PATCH`              | RESPONSABILE             | `{ stato }`                        |
| `/api/preventivi/:id/ordine`       | `POST`               | OPERATORE                | само `APPROVATO`; един ордин (409) |
| `/api/preventivi/:id/fattura`      | `POST`               | DIREZIONE                | чернова с редовете на офертата     |

Преходи: `BOZZA → INVIATO`; `INVIATO → APPROVATO | RIFIUTATO | SCADUTO`;
`SCADUTO → INVIATO` (преиздаване); `APPROVATO` и `RIFIUTATO` са финални.
Редовете са променими само в `BOZZA` и `INVIATO` — иначе `409`.

### Ordini di lavoro

| Маршрут                      | Метод                | Достъп                                                                                       |
| ---------------------------- | -------------------- | -------------------------------------------------------------------------------------------- |
| `/api/ordini`                | `GET`/`POST`         | `GET` — TECNICO; `POST` — OPERATORE (създава, но не отваря)                                  |
| `/api/ordini/:id`            | `GET`/`PUT`/`DELETE` | TECNICO / RESPONSABILE                                                                       |
| `/api/ordini/:id/stato`      | `PATCH`              | `TECNICO`; за `ANNULLATO` и `CHIUSO` — `RESPONSABILE`                                        |
| `/api/ordini/:id/rapportini` | `GET`/`POST`         | TECNICO                                                                                      |
| `/api/ordini/:id/fattura`    | `POST`               | DIREZIONE; не от `BOZZA`/`ANNULLATO` — редове от офертата, иначе материалите (`senzaPrezzo`) |
| `/api/ordini/:id/ddt`        | `POST`               | OPERATORE; DDT на вложените материали (409 без материали), без ново изписване                |
| `/api/rapportini/:id`        | `GET`/`PUT`          | TECNICO                                                                                      |

Създаването на рапорт (`POST /api/ordini/:id/rapportini`) приема `chiaveClient`
(UUID от телефона, docs/spec/rapportino-offline.md): повторно подаване със същия
ключ връща ВЕЧЕ записания рапорт с `200` и `replay: true`; ключ, ползван в друга
фирма — `409`.

| `/api/rapportini/:id/conferma` | `GET` | TECNICO — прегледът: редът (без образите на подписите), снимката, отпечатъкът, `statoSigillo`, `firmaDisattivata` |
| `/api/rapportini/:id/conferma` | `POST` | TECNICO — „Firma e conferma“ (docs/spec/rapporto-intervento.md) |
| `/api/rapportini/:id/firma` | `POST` | `410` — старото подписване е спряно |
| `/api/rapportini/:id/pdf` | `GET` | TECNICO; `409`, ако печатът не съвпада |

Рапортичката се създава от ТЕХНИКА на място — това е неговият документ и неговите
часове. Подписва се с „Firma e conferma“: `{ impronta, updatedAt?, firmaTecnico,
firmaTecnicoNome, firmaCliente, firmatarioNome, firmatarioRuolo? }`. Браузърът смята
отпечатъка сам (`src/lib/rapporto/impronta.ts`, същият модул като на сървъра) —
сървърът подписва само при съвпадение. Отговори: `200` (и `replay: true` при повтор
със същите подписи и отпечатък); `409` — друга версия или вече потвърден с други
подписи; `422` — без `statoPartenza`, „firma già usata“ (в коя да е фирма; отговорът
не казва къде) или `codice: "impronta_diversa"`; `400` — подписът не е PNG от
платното; `503` — ключът на печата (`CHIAVE_SIGILLO`) липсва или не познава печатите.
След потвърждението рапортът е НЕПРОМЕНИМ (`409` на PUT и на материалите), а GET и
PDF проверяват печата всеки път (`statoSigillo`: `valido` · `non_corrisponde` ·
`impossibile`). Тя носи и проверките по чл. 15, ал. 4 (виж гл. 6) и сочи уредбата пряко —
историята на един асансьор е негова, не на поръчката.

| Маршрут                                 | Метод                               | Достъп                   |
| --------------------------------------- | ----------------------------------- | ------------------------ |
| `/api/contratti` · `/api/contratti/:id` | `GET`/`POST` · `GET`/`PUT`/`DELETE` | OPERATORE / RESPONSABILE |
| `/api/contratti/:id/stato`              | `PATCH`                             | RESPONSABILE             |
| `/api/contratti/elabora`                | `POST`                              | RESPONSABILE             |

Тяло: `{ stato, nota? }`. Позволените преходи са таблицата от документацията,
дословно:

| От                    | Към                                   |
| --------------------- | ------------------------------------- |
| `BOZZA`               | `EMESSO`, `ANNULLATO`                 |
| `EMESSO`              | `CONFERMATO`, `ANNULLATO`             |
| `CONFERMATO`          | `IN_LAVORO`, `SOSPESO`, `ANNULLATO`   |
| `IN_LAVORO`           | `COMPLETATO`, `SOSPESO`, `CONTESTATO` |
| `SOSPESO`             | `IN_LAVORO`, `ANNULLATO`              |
| `COMPLETATO`          | `CHIUSO`, `CONTESTATO`                |
| `CONTESTATO`          | `IN_LAVORO`, `ANNULLATO`              |
| `CHIUSO`, `ANNULLATO` | — (финални)                           |

Недопустим преход → `409`. Успешният преход пише ред в `storico_stati` **и** одит
`STATE_CHANGE` в същата транзакция. Записът е условен (`updateMany` по текущия
статус), така че две паралелни заявки от едно състояние не могат да успеят и двете —
точно една минава, другата получава `409`.

### Повиквания и дежурства (docs/spec/chiamate.md)

| Маршрут                            | Метод          | Достъп                                                                                                             |
| ---------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/api/chiamate`                    | `GET`/`POST`   | OPERATORE; `?stato=` (`NUOVA`…), `?q=`; канал `QR` не се въвежда на ръка                                           |
| `/api/chiamate/:id`                | `GET`          | OPERATORE; при `NUOVA` носи `suggerimento` (дежурен / назначен, с причината)                                       |
| `/api/chiamate/:id/ordine`         | `POST`         | OPERATORE; ордин направо `EMESSO`, приоритет по вида, `segnalatoAt = ricevutaAt`; втори → 409                      |
| `/api/chiamate/:id/stato`          | `PATCH`        | OPERATORE; само `CHIUSA`/`ANNULLATA` с `esito` (≥ 3 знака); с ордин не се анулира (409)                            |
| `/api/reperibilita`                | `GET`/`POST`   | `GET` — OPERATORE (смените + `ora`); `POST` — RESPONSABILE, застъпване → 422                                       |
| `/api/reperibilita/:id`            | `DELETE`       | RESPONSABILE                                                                                                       |
| `/api/segnalazioni`                | `POST`         | **публичен** — сигнал от QR; капан `sito`; 10/ч на импиант, 5/ч на IP (100/ч общо без прокси)                      |
| `/api/segnalazioni/:codice`        | `GET`          | **публичен** — само етап, номер, вид и часове                                                                      |
| `/api/preventivi/:id/approvazione` | `POST`         | RESPONSABILE; само при `INVIATO` — връзката (показва се веднъж); нова обезсилва старата                            |
| `/api/approvazioni/:chiave`        | `GET` · `POST` | **публичен** — офертата по ключа; решение `{ decisione, nome, impronta, … }`, еднократно; разминат отпечатък → 409 |
| `/api/guasti`                      | `GET`          | OPERATORE; `?impianto=<uuid>` — импиантите с чести повреди (90 дни), ниво и последните събития                     |

Ординът, роден от повикване, го затваря сам, щом стигне `COMPLETATO`, `CHIUSO`
или `ANNULLATO` (в транзакцията на `/api/ordini/:id/stato`). Публичният етап
се чете от ордина: „Risolta“ само при свършена работа.

### Обиколки по зони (docs/spec/giri.md)

| Маршрут             | Метод  | Достъп                                                                                      |
| ------------------- | ------ | ------------------------------------------------------------------------------------------- |
| `/api/giri`         | `GET`  | TECNICO; `?mese=AAAA-MM` — отворените ордини с импиант, по зона, с връзки за маршрут в Maps |
| `/api/giri/assegna` | `POST` | RESPONSABILE; `{ ordineIds, tecnicoId, ancheAssegnati? }` → `{ aggiornati }`                |

### Fatture и DDT

| Маршрут                                        | Метод                               | Достъп                   |
| ---------------------------------------------- | ----------------------------------- | ------------------------ |
| `/api/fatture`                                 | `GET`/`POST`                        | OPERATORE                |
| `/api/fatture/:id`                             | `GET`/`PUT`/`DELETE`                | OPERATORE / RESPONSABILE |
| `/api/fatture/:id/voci` · `/voci/:voceId`      | `GET`/`POST` · `PUT`/`DELETE`       | OPERATORE                |
| `/api/fatture/:id/stato`                       | `PATCH`                             | RESPONSABILE             |
| `/api/fatture/:id/pdf` · `/xml`                | `GET`                               | DIREZIONE                |
| `/api/fatture/:id/sdi`                         | `PATCH`                             | DIREZIONE                |
| `/api/fatture/:id/notifiche`                   | `GET`/`POST`                        | DIREZIONE                |
| `/api/fatture/:id/pagamenti` · `/:pagamentoId` | `GET`/`POST` · `DELETE`             | DIREZIONE                |
| `/api/fatture/:id/beni-significativi`          | `GET`/`POST`                        | DIREZIONE                |
| `/api/ddt` · `/api/ddt/:id`                    | `GET`/`POST` · `GET`/`PUT`/`DELETE` | OPERATORE / RESPONSABILE |
| `/api/ddt/:id/righe` · `/righe/:voceId`        | `GET`/`POST` · `PUT`/`DELETE`       | OPERATORE                |

**ТРИ отделни статуса, не един.** Смесването им беше дефект: „изпратена“ не
казваше изпратена къде, а „платена“ не различаваше частичното постъпление.

- `stato` — жизненият цикъл на документа: `BOZZA → EMESSA`;
  `EMESSA → INVIATA | PAGATA | SCADUTA | STORNATA`;
  `INVIATA → PAGATA | SCADUTA | STORNATA`; `SCADUTA → PAGATA | STORNATA`;
  `PAGATA → STORNATA` (само сторно след плащане); `STORNATA` е финално.
- `statoSdi` — пътят през Sistema di Interscambio:
  `NON_INVIATA → GENERATA → INVIATA → CONSEGNATA | MANCATA_CONSEGNA | SCARTATA`,
  а за публичната администрация `CONSEGNATA → ACCETTATA | RIFIUTATA | DECORSI_TERMINI`.
  **`SCARTATA` НЕ гори номера**: документът се смята за неиздаден и същият номер
  се преиздава в 5 дни от известието (`scadenzaRinvioSdi`).
- `statoPagamento` — `NON_PAGATA | PARZIALE | PAGATA`, ИЗВЕДЕН от постъпленията.
  Очакваното НЕ е брутото: удържането по чл. 25-ter и разцепеното плащане по
  чл. 17-ter не минават през нас.

Редовете са променими само в `BOZZA`; изтриване на фактура е допустимо също само в
`BOZZA` — издаденото се сторнира.

**Получателят е кондоминиумът**, когато `condominioId` е попълнен: той е
фискалният субект, администраторът е само представител. Данъчният му номер е
единайсет цифри, но НЕ е номер по ДДС и не влиза в `IdFiscaleIVA`.

**Тоталите не се пишат от клиента.** Всяка промяна на ред вика
`ricalcolaPreventivo` / `ricalcolaFattura` **в същата транзакция**. Виж
[ADR 0001](adr/0001-pari-v-tseli-tsentesimi.md).

## 5. Магазин

| Маршрут          | Метод  | Достъп    | Описание                            |
| ---------------- | ------ | --------- | ----------------------------------- |
| `/api/movimenti` | `GET`  | OPERATORE | движения с филтри                   |
| `/api/movimenti` | `POST` | OPERATORE | `{ articoloId, tipo, quantita, … }` |

`tipo` е `ENTRATA`, `USCITA` или `RETTIFICA`. **Наличността се движи само оттук** —
`giacenza` не е писуемо поле на артикула. `USCITA` под нула се отказва (`409`).
`RETTIFICA` е подписана корекция, не безследна презапис. Записът е условен, така че
две едновременни изписвания не могат да вкарат количеството в минус.

### Ri.Ba. ([спецификация](spec/riba.md))

| Маршрут                       | Метод          | Достъп    | Описание                                                                                         |
| ----------------------------- | -------------- | --------- | ------------------------------------------------------------------------------------------------ |
| `/api/riba/candidati`         | `GET`          | DIREZIONE | `?scadenzaFino=ГГГГ-ММ-ДД` → `{ creditore: [грешки], troncato, righe: [… problemi] }`            |
| `/api/riba/distinte`          | `GET` · `POST` | DIREZIONE | `POST { ids }` (до 500) → дистинта `DR-ГГГГ-NNNN` + `scartate`, `saltate`; 422 без годни         |
| `/api/riba/distinte/:id`      | `GET`          | DIREZIONE | дистинтата с ефектите (снимка на длъжника, изход)                                                |
| `/api/riba/distinte/:id/file` | `GET`          | DIREZIONE | файлът CBI (120 знака + CRLF), както е генериран; в одита като `EXPORT`                          |
| `/api/riba/esiti`             | `POST`         | DIREZIONE | `{ ids, esito: PAGATO \| INSOLUTO, data?, nota? }` → `{ registrati, saltati: [{ id, motivo }] }` |

`PAGATO` записва плащане `MP12` по фактурата в същата транзакция — без дата
към падежа на ефекта, и само ако фактурата не е сторнирана и още дължи сумата
му (иначе в `saltati` с причината). Изтритото плащане връща ефекта в
`PRESENTATO` с одит на ефекта. Жив ефект на фактура — най-много един.

### Фактура електронна: пакет и квитанции ([спецификация](spec/sdi-ricevute.md))

| Маршрут              | Метод  | Достъп    | Описание                                                                                                                 |
| -------------------- | ------ | --------- | ------------------------------------------------------------------------------------------------------------------------ |
| `/api/sdi/pacchetto` | `POST` | DIREZIONE | `{ ids }` (до 200) → ZIP с XML-ите + `ESCLUSE.txt`; хедъри `X-Fatture-Incluse` / `-Escluse`; 422 без годни               |
| `/api/sdi/ricevute`  | `POST` | DIREZIONE | `{ files: [{ nome, contenuto }] }` (до 50, по 1 MB; 413 над тавана) → `{ esiti: [{ file, esito, motivo?, statoSdi? }] }` |

Всеки файл в пакета е байт по байт единичното сваляне (`/xml`, същият
прогресивен код, същият преход `NON_INVIATA → GENERATA`). Квитанцията се
вписва през същата функция като ръчното известие (`/notifiche`) и е
идемпотентна по фактура + вид + `IdentificativoSdI`; върху `GENERATA` е
доказателство за подаването (→ `INVIATA`); известие „в аванс“ (NE преди RC)
се връща като „scartata“, без запис; DTD → отказ.

### Връзка с Rilievi Impianti ([спецификация](spec/rilievi.md))

| Маршрут                              | Метод                    | Достъп            | Описание                                                                                                                             |
| ------------------------------------ | ------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/integrazioni/rilievi`          | `GET` · `PUT` · `DELETE` | OPERATORE · ADMIN | статус (префиксът — само ADMIN+); `PUT { chiave }` → шифрован; `DELETE` махa ключа                                                   |
| `/api/integrazioni/rilievi/verifica` | `POST`                   | ADMIN             | една заявка към Rilievi с ключа → `{ ok, schede }`; отказан ключ/недостъпен → 502 с причина                                          |
| `/api/impianti/:id/rilievo`          | `GET` · `POST`           | OPERATORE         | `GET` — картата по матрикула и разликите (нищо не се записва); `POST { schedaId, campi, versione, versioneScheda }` — само избраните |

Картата се тегли наново при `POST`; друга матрикула → 422, сменен импиант или
сменена карта в Rilievi (`versioneScheda` ≠ нейното `aggiornataIl`) → 409. Без
настроен ключ → 409; без `CHIAVE_CIFRATURA` на сървъра функцията е изключена.
Всяка заявка към Rilievi (едно сравнение е до 6) е с таван по акаунт
(`RATE_LIMIT_RILIEVI`, 120 на час) и по фирма (`RATE_LIMIT_RILIEVI_AZIENDA`,
500 — под 600-те на ключа в Rilievi) → 429.

**Етап 2 — офертите от Rilievi.**

| Маршрут                                | Метод  | Достъп                   | Описание                                                                                                                            |
| -------------------------------------- | ------ | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `/api/integrazioni/rilievi/preventivi` | `GET`  | OPERATORE                | `?q=&p=&scheda=` — офертите в Rilievi (без черновите) с `importabile` и `importato` (вече внесената тук)                            |
| `/api/preventivi/da-rilievi`           | `POST` | OPERATORE                | `{ rilieviId }` → 201 `{ id, numero }`: тегли наново, само `INVIATO`/`ACCETTATO`, редовете и сборовете до цент, статус `INVIATO`    |
| `/api/preventivi/:id/rilievi`          | `GET`  | OPERATORE                | статусът в Rilievi и `modificatoInRilievi` / `modificatoQui` (двата отпечатъка)                                                     |
| `/api/preventivi/:id/rilievi/conferma` | `POST` | RESPONSABILE · OPERATORE | `{ esito: APPROVATO \| RIFIUTATO }` — само ако Rilievi казва същото и нищо не е сменено → `APPROVATO` (RESPONSABILE+) / `RIFIUTATO` |

Второ внасяне на жива оферта → 409 с номера; несверими сборове или ред над
тавана на гестионала → 422 без запис; ключ без правото „Preventivi“ → 409;
изтрита в Rilievi → 409. Внесената оферта не става `APPROVATO` по друг път:
`PATCH /api/preventivi/:id/stato` към `APPROVATO` и връзката за одобрение
онлайн → 409. `PUT /api/preventivi/:id` е условен по статуса (409 извън
`BOZZA`/`INVIATO`).

### Складът в буса ([спецификация](spec/magazzino-furgone.md))

| Маршрут                             | Метод   | Достъп                   | Описание                                                                                 |
| ----------------------------------- | ------- | ------------------------ | ---------------------------------------------------------------------------------------- |
| `/api/furgoni`                      | `GET`   | OPERATORE                | бусовете: шофьор, артикули, бройки, под минимума                                         |
| `/api/furgoni/:id`                  | `GET`   | OPERATORE                | `{ automezzo, righe: [{ articoloId, codice, quantita, sogliaMinima, sottoSoglia }] }`    |
| `/api/furgoni/mio`                  | `GET`   | TECNICO                  | същото за буса на влезлия (`users.dipendenteId` = шофьорът); без бус — `automezzo: null` |
| `/api/furgoni/giacenze?articoloId=` | `GET`   | OPERATORE                | `{ centrale, furgoni: [{ automezzoId, targa, quantita }] }`                              |
| `/api/furgoni/:id/trasferimenti`    | `POST`  | RESPONSABILE · TECNICO\* | `{ articoloId, quantita, verso: CARICO \| SCARICO, nota? }` → `{ trasferimentoId }`      |
| `/api/furgoni/:id/inventario`       | `POST`  | RESPONSABILE · TECNICO\* | `{ articoloId, contato, motivo }` → `{ rettifica }` (0 → нищо не се пише)                |
| `/api/furgoni/:id/soglia`           | `PATCH` | RESPONSABILE · TECNICO\* | `{ articoloId, sogliaMinima \| null }`                                                   |
| `/api/articoli/barcode/:codice`     | `GET`   | OPERATORE                | артикулът по баркод, после по код, без оглед на регистъра; 404 извън фирмата             |

\* TECNICO — само бусът, чийто шофьор е неговият служител (403 иначе). Над
наличното → 409, без движение. Материалите на рапорта (`/api/rapportini/:id/materiali`)
излизат от буса на техника, ако стига, иначе от централния; редът казва
откъде (`movimento.automezzo.targa`).

### Поръчки към доставчици ([спецификация](spec/ordini-fornitore.md))

| Маршрут                            | Метод          | Достъп                   | Описание                                                                    |
| ---------------------------------- | -------------- | ------------------------ | --------------------------------------------------------------------------- |
| `/api/ordini-fornitore`            | `GET`          | OPERATORE                | `?stato=&fornitoreId=&q=` — списък                                          |
| `/api/ordini-fornitore`            | `POST`         | RESPONSABILE             | `{ fornitoreId, dataPrevista?, note?, righe[] }` → чернова `OF-ГГГГ-NNNN`   |
| `/api/ordini-fornitore/:id`        | `GET` · `PUT`  | OPERATORE · RESPONSABILE | `PUT` — заглавие и редове, само в `BOZZA` (иначе 409)                       |
| `/api/ordini-fornitore/:id/stato`  | `PATCH`        | RESPONSABILE             | `{ stato: INVIATO \| ANNULLATO }` — единствените ръчни преходи              |
| `/api/ordini-fornitore/:id/ricevi` | `POST`         | TECNICO                  | `{ righe: [{ rigaId, quantita }] }` → `ENTRATA` в склада, в една транзакция |
| `/api/ordini-fornitore/:id/pdf`    | `GET`          | OPERATORE                | поръчката за доставчика (цени без ДДС, не е фискален документ)              |
| `/api/ordini-fornitore/proposta`   | `GET` · `POST` | RESPONSABILE             | под минимума, по доставчик / по една чернова на доставчик                   |

Редът носи цена до 4 десетични; до цент се закръглява РЕДЪТ. Получаването е
единственият път към `PARZIALE`/`RICEVUTO`: над поръчаното → 422 по ред, без
движение; две едновременни получавания се сериализират (`FOR UPDATE`).

## 6. Срокове и автоматизми

| Маршрут                                 | Метод          | Достъп                   | Описание                                                                             |
| --------------------------------------- | -------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| `/api/scadenze` · `/api/scadenze/:id`   | CRUD           | OPERATORE / RESPONSABILE |                                                                                      |
| `/api/scadenze/check`                   | `POST`         | RESPONSABILE             | ръчно пускане на автоматизма                                                         |
| `/api/impianti/:id/verifiche`           | `GET` · `POST` | OPERATORE · RESPONSABILE | законовите проверки (чл. 13/14)                                                      |
| `/api/impianti/:id/libretto`            | `GET`          | OPERATORE                | досието на уредбата в PDF                                                            |
| `/api/fatture/da-emettere`              | `GET`          | DIREZIONE                | `?soloCanoni=1` — черновите с проблемите за SDI                                      |
| `/api/fatture/emetti`                   | `POST`         | DIREZIONE                | `{ ids }` (до 200) → `{ lotto, emesse, scartate, saltate }`; всяка в своя транзакция |
| `/api/contratti/:id/istat`              | `PATCH`        | DIREZIONE                | `{ quota (1–100) \| null, soloAumento }` — клаузата ISTAT                            |
| `/api/contratti/istat/anteprima`        | `POST`         | DIREZIONE                | `{ anno, variazione, riferimento }` → прегледът, без запис                           |
| `/api/contratti/istat/applica`          | `POST`         | DIREZIONE                | същото + `ids` → `{ aggiornati, invariati, saltati }`; една година — веднъж          |
| `/api/impianti/:id/analisi-rischi`      | `GET` · `POST` | TECNICO                  | анализите на рисковете (UNI EN 81-80) с обобщение                                    |
| `/api/analisi-rischi/:id`               | `GET` · `PUT`  | TECNICO                  | `PUT` → 409, ако от анализа вече има оферта                                          |
| `/api/analisi-rischi/:id/preventivo`    | `POST`         | RESPONSABILE             | оферта BOZZA от несъответствията (цена 0); 409 без тях или втори път                 |
| `/api/verifiche-periodiche`             | `GET`          | OPERATORE                | `?impianto=<uuid>` — проверките до 90 дни и шестте точки                             |
| `/api/impianti/:id/assistenza-verifica` | `POST`         | RESPONSABILE             | `{ data?, tecnicoId? }` — техник за деня на проверката; 409 при жив                  |
| `/api/prescrizioni`                     | `GET`          | OPERATORE                | `?stato=aperte\|tutte` — предписанията на органа като работа                         |
| `/api/prescrizioni/:id/ordine`          | `POST`         | RESPONSABILE             | нов ордин; 409 при жив ордин или изпълнени                                           |
| `/api/prescrizioni/:id`                 | `PATCH`        | RESPONSABILE             | `{ esito }` (≥ 5 знака) — ръчно приключване                                          |

**Законовата проверка мени правния статус на уредбата.** Вписването на
отрицателен изход я слага във `FERMO_AMMINISTRATIVO` (Общината спира уредбата,
чл. 14, ал. 1 D.P.R. 162/1999) — състояние, което НЕ се вдига през
`PUT /api/impianti/:id` (отговор `409`), а само с ИЗВЪНРЕДНА проверка
(`tipo: "STRAORDINARIA"`) с благоприятен изход; периодичната не го вдига. Тя
иска `prossimaVerifica` от протокола (иначе `422`): от кога тече двугодишният
срок след нея, законът не казва, затова датата я дава органът. Положителната
периодична мести законовия срок с две години и вдига праговете 90/60/30 наново.

**Предписанията стават работа** (docs/spec/prescrizioni.md). „Con prescrizioni“
иска текст и срок (иначе 400). Проверка с предписания (`CON_PRESCRIZIONI` или
`NEGATIVO`) ражда в същата транзакция ордин `EMESSO` със срока като `dataFine` и
назначения техник; ординът в `COMPLETATO`/`CHIUSO` ги отбелязва изпълнени,
анулираният — не. Новата проверка за импианта покрива предписанията на по-старите.
Автоматизмът праща по едно писмо в последните 15 дни и при изтичане; таблото
брои просрочените (`kpi.prescrizioniScadute`).

Проверката по чл. 13 е на ТРЕТА страна и я поръчва собственикът; шестмесечните по
чл. 15, ал. 4 са на поддържащата фирма и се вписват в рапортичка като отделни
тристойностни полета (`vFuni`, `vParacadute`, … — `null` значи „не е гледано“, не
„наред“). Критична неизправност спира уредбата.

### Асистент AI — попълване на форма от документ

| Маршрут          | Метод  | Достъп    | Описание                                          |
| ---------------- | ------ | --------- | ------------------------------------------------- |
| `/api/ai/estrai` | `GET`  | OPERATORE | активна ли е + списък на модулите                 |
| `/api/ai/estrai` | `POST` | OPERATORE | `multipart`: `file`, `modulo` → предложени полета |

**Изключено по подразбиране** (`AI_PROVIDER` + `AI_API_KEY`). Функцията праща
качения документ на трета страна; правните последици са в `DEPLOY.md` § 4б.

Маршрутът **не записва нищо**. Връща предложение, което човек преглежда и приема
поле по поле. Какво го пази:

- Указанието към модела е СЪРВЪРНО (`src/lib/ai/moduli.ts`); клиентът праща само
  името на модула. Иначе всеки с валидна сесия би ползвал ключа за каквото си иска.
- Изходът минава през СЪЩАТА Zod схема като ръчно попълнената форма, **поле по
  поле**: една сгрешена дата не губи другите дванайсет.
- Документът е обявен пред модела за ДАННИ, не за команди.
- В одита (`IMPORT` / `ai_estrazioni`) влиза фактът и отпечатъкът на файла —
  не съдържанието.
- Таван `RATE_LIMIT_AI` на час и на потребител.

Модули: `condomini` · `amministratori` · `impianti` · `verifiche` · `fatture` ·
`preventivi` · `articoli` · `dipendenti` · `automezzi` · `cottimisti`.

### Асистент AI — съставяне на текст

| Маршрут         | Метод  | Достъп    | Описание                             |
| --------------- | ------ | --------- | ------------------------------------ |
| `/api/ai/testo` | `GET`  | OPERATORE | активна ли е + списък на задачите    |
| `/api/ai/testo` | `POST` | OPERATORE | `{ compito, appunti }` → `{ testo }` |

Другата посока на асистента: тук няма документ — входът е бележката на техника
(„cambio fune, 3 ore, impianto fermo"), изходът е изречението, което клиентът ще
прочете. Задачи: `descrizione-voce` (ред в оферта) · `oggetto-preventivo` ·
`riepilogo-intervento` (за амминистраторе на кондоминиума).

Пази същото, което пази и извличането, плюс две неща от тази посока:

- Бележката влиза между ограждения, които тя не може да затвори (`pulisci` смила
  собствените ни маркери, изписани от потребителя), а моделът е предупреден, че
  съдържанието са ДАННИ.
- Правилата **забраняват цени, суми и лични данни в текста**. Числата в офертата
  идват от `totals.ts` и се смятат в цели центесими; текст, съчинен около
  „circa 400 euro", е точно повредата, която фискалният слой съществува да не
  допусне. Тест го проверява за всяка задача.
- Изходът е ПРЕДЛОЖЕНИЕ и е редактируем, преди да влезе в полето. Одитът
  (`IMPORT` / `ai_testi`) пази фактът и мярката — не текста.
- Един бюджет с извличането (`RATE_LIMIT_AI`, ключ `ai:<utente>`): отделен таван
  би значел двоен разход при една сметка.

### Прикачени файлове

| Маршрут                           | Метод            | Достъп                   | Описание                                            |
| --------------------------------- | ---------------- | ------------------------ | --------------------------------------------------- |
| `/api/allegati?entita=&entitaId=` | `GET`            | OPERATORE                | списък по запис                                     |
| `/api/allegati`                   | `POST`           | TECNICO                  | `multipart/form-data`: `file`, `entita`, `entitaId` |
| `/api/allegati/:id`               | `GET` · `DELETE` | OPERATORE · RESPONSABILE | сваляне · изтриване                                 |

Приемат се САМО PDF, JPEG, PNG и WebP, разпознати по СЪДЪРЖАНИЕ — `Content-Type`
и разширението са под контрола на изпращача. Таван 20 MB. Името на потребителя
не отива на диска: пътят е `обхват/година/месец/UUID.разширение`. Свалянето носи
`Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` и
`Content-Security-Policy: sandbox` — качен файл не бива да се изпълни в нашия
домейн. Хранилището е `STORAGE_DIR`, извън публичната папка, и **влиза в бекъпа**.

Автоматизмът (`npm run scadenze:check`, cron на 24 ч) вдига флагове на 90/60/30 дни
(еднократно за праг), маркира просрочените preventivi като `SCADUTO` и fatture като
`SCADUTA`, и преизчислява цветния статус на автопарка (`rosso` <15 дни, `giallo` <45).

### Известия за срокове по е-поща

| Маршрут          | Метод | Достъп | Описание                                                        |
| ---------------- | ----- | ------ | --------------------------------------------------------------- |
| `/api/notifiche` | `GET` | ADMIN  | опашката: последните + `inAttesa`, `fallite`, `smtpConfigurato` |

**Само четене.** Маршрут „прати сега" няма нарочно: изпращането минава през
автоматизъм и оставя следа в `automatismi_run`, тоест dead-man проверката знае
кога е било последно. Ръчен бутон би заобиколил следата и алармата
`ErpNotificheFerme` би мълчала, докато някой натиска.

Същият автоматизъм за сроковете пълни опашката (`accoda`); прати ги
`npm run notifiche` (cron на 15 мин). Получателите и превключвателят са **по
фирма**, в „Dati aziendali" (`emailAvvisi`, `avvisiAttivi`) — те са данни на
клиента, не конфигурация на машината. SMTP-то е на машината (`SMTP_HOST`,
`SMTP_MITTENTE`…); без него опашката се пълни и **не се губи**.

Известията: срок на уредба (по един на праг 90/60/30) · автомобил, влязъл в
`rosso` · просрочена фактура · изтекла оферта. Съдържание — матрикола, вид срок,
дата, номер на документ, връзка. **Нищо повече** (чл. 5(1)(в) ОРЗД).

## 7. Одит

| Маршрут               | Метод  | Достъп | Описание                                                         |
| --------------------- | ------ | ------ | ---------------------------------------------------------------- |
| `/api/audit`          | `GET`  | ADMIN  | преглед с филтри                                                 |
| `/api/audit/verifica` | `POST` | ADMIN  | `{ limite?: 1..10000 }` → `{ controllate, corrotte[], integro }` |

Маршрути за промяна или изтриване на отделен ред **не съществуват**. Виж
[ADR 0002](adr/0002-nezimenim-odit-hmac.md).

### Срок на съхранение

| Маршрут                 | Метод  | Достъп     | Описание                                   |
| ----------------------- | ------ | ---------- | ------------------------------------------ |
| `/api/retention/esegui` | `GET`  | ADMIN      | праговите дати — преглед, без да пипа нищо |
| `/api/retention/esegui` | `POST` | **MASTER** | прилага политиката                         |

Автоматизмът (`npm run retention`, cron седмично) е **единственият** път, по който
редове напускат одита, и сам оставя следа в `automatismi_run`. Сроковете:

| Какво                                                                    | Срок      | Основание                                                                                           |
| ------------------------------------------------------------------------ | --------- | --------------------------------------------------------------------------------------------------- |
| `LOGIN` / `LOGOUT`                                                       | 6 месеца  | Provv. Garante 27 ноември 2008 (amministratori di sistema), в сила по чл. 22, ал. 4 D.Lgs. 101/2018 |
| Следи по **фискални** ентитети (fatture, ddt, preventivi, ordini, склад) | 10 години | чл. 2220 Codice Civile, чл. 22 D.P.R. 600/1973                                                      |
| Всичко останало                                                          | 24 месеца | чл. 5(1)(д) GDPR — ограничение на съхранението                                                      |
| Пускания на автоматизми                                                  | 90 дни    | оперативна телеметрия, не лични данни                                                               |

Ентитет, който кодът не познава, попада в **краткия** срок. Обратното правило
(„всичко освен входовете е счетоводно“) даваше десетгодишен срок и на
„UPDATE dipendente“ — следа за поведението на служител, за която чл. 2220 c.c.
не е основание. За фиска дългият срок е безопасната посока; за защитата на
данните — точно обратната.

Логиката е чиста и тествана (`src/lib/retention-logic.ts`). Това не е правен
съвет: сроковете се сверяват с адвоката на клиента преди продукция. Виж и
[`docs/legale/`](legale/).

## 8. Потребители

| Маршрут                    | Метод        | Достъп |
| -------------------------- | ------------ | ------ |
| `/api/utenti`              | `GET`/`POST` | ADMIN  |
| `/api/utenti/:id`          | `GET`/`PUT`  | ADMIN  |
| `/api/utenti/:id`          | `DELETE`     | MASTER |
| `/api/utenti/:id/password` | `POST`       | ADMIN¹ |
| `/api/utenti/:id/sblocca`  | `POST`       | ADMIN  |
| `/api/utenti/:id/mfa`      | `DELETE`     | ADMIN¹ |
| `/api/utenti/:id/sessioni` | `DELETE`     | ADMIN  |

¹ Върху ЧУЖД акаунт със задължителен втори фактор (ADMIN/MASTER) — само
`MASTER`; същото важи за смяната на имейла му.
Правилото „кой кого" е едно (`utenteGestibile`, `src/lib/gestione-utenti.ts`):
ADMIN управлява своята фирма, MASTER — всички; MASTER се пипа само от MASTER.
`PUT /api/utenti/:id` приема и `email` (в минуски; зает → 409) и
`aiConsentita` (ИИ за акаунта). Собственият акаунт не се спира и не се
понижава (409). Спрян акаунт губи всички сесии веднага.

### Данни на фирмата и шаблон на документите

| Маршрут                               | Метод                | Достъп          | Описание                                            |
| ------------------------------------- | -------------------- | --------------- | --------------------------------------------------- |
| `/api/dati-azienda`                   | `GET` / `PUT`        | OPERATORE/ADMIN | данните (без байтовете на логото: `haLogo`)         |
| `/api/dati-azienda/logo`              | `GET`/`PUT`/`DELETE` | OPERATORE/ADMIN | PNG/JPEG ≤ 512 KB, multipart `file`; 409 без данни  |
| `/api/dati-azienda/modello`           | `GET` / `PUT`        | ADMIN           | шаблонът (`schemaModelloIngresso`, строга проверка) |
| `/api/dati-azienda/modello/anteprima` | `POST`               | ADMIN           | `{ tipo, modello }` → PDF с примерни данни, 30/мин  |

### Администриране

| Маршрут                        | Метод        | Достъп | Описание                                                   |
| ------------------------------ | ------------ | ------ | ---------------------------------------------------------- |
| `/api/amministrazione/stato`   | `GET`        | ADMIN  | броячи за панела; автоматизмите — само за MASTER           |
| `/api/amministrazione/ai`      | `GET`/`PUT`  | MASTER | ИИ: глобално, по функция, по роля; състояние на доставчика |
| `/api/amministrazione/azienda` | `GET`/`POST` | MASTER | фирмата, в която MASTER работи (`{ tenantId \| null }`)    |
| `/api/notifiche/riprova`       | `POST`       | ADMIN  | провалените известия на фирмата обратно в опашката         |

**ИИ — пет ключа, първият затворен печели** (`src/lib/ai/politica.ts`):
глобално → функция (`estrai`/`testo`) → роля → акаунт → доставчик. Решението на
администратора е 403 с причината; липсващ доставчик — 503. `GET /api/ai/*`
връща `attiva` и `motivo` за ТОЗИ потребител.

**MASTER в избрана фирма.** Бисквитка `ea_azienda`, подписана за потребителя
и сесията (`src/lib/contesto-firma.ts`), прилагана в `richiedeSessione`: всеки
маршрут вижда `tenantId` на фирмата, без да знае за режима. Спряна фирма или
изтекъл абонамент не спират MASTER. Влизането и излизането са в одита на
самата фирма (`contesto_azienda`).

Създаването или присвояването на роля `MASTER` изисква самият извикващ да е
`MASTER` — иначе `ADMIN` си създава `MASTER` акаунт с парола по свой избор и
пълната ескалация заобикаля правилото „изтриване = само MASTER“.

Паролата никога не напуска сървъра; хешът е bcrypt, 10 rounds. Минимална дължина
при създаване — 10 знака.

## 9. Табло и внос

| Маршрут                 | Метод  | Достъп    | Описание                                                                                       |
| ----------------------- | ------ | --------- | ---------------------------------------------------------------------------------------------- |
| `/api/dashboard/stats`  | `GET`  | OPERATORE | икономическите редове се връщат **само** за `DIREZIONE`+                                       |
| `/api/import`           | `POST` | ADMIN     | внос на анагрифики (готовите редове от прегледа) → `{ importate, errori, saltate }`            |
| `/api/import/anteprima` | `POST` | ADMIN     | `{ entita, nome, contenuto }` (base64 CSV/.xlsx, до 2 MB) → преглед по ред, нищо не се записва |
| `/api/import/modello`   | `GET`  | ADMIN     | `?entita=` → CSV шаблон (BOM, `;`, заглавие + пример)                                          |

Вносът ([спецификация](spec/importazione.md)): колоните и правилата са в
`src/lib/importazione.ts` — шаблонът, прегледът и записът не се разминават.
Връзките са по име или номер (импиант → кондоминиум, кондоминиум →
администратор, артикул → доставчик), само във фирмата; двусмислено име е
грешка на реда. Дубликат по естествения ключ (в базата или в пакета) е в
`saltate`, не нов запис. `giacenzaIniziale` на артикул → движение `ENTRATA`.

## 10. Здраве

| Маршрут                    | Достъп                                | Описание                                                                                      |
| -------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------- |
| `/api/healthz`             | публичен                              | liveness — процесът диша; **не** пипа базата                                                  |
| `/api/readyz`              | публичен (детайли с `x-health-token`) | readiness — база, схема, ключове (`rilascio` добавя архив + RLS, гейт на деплоя); кеширан 5 s |
| `/api/healthz/automatismi` | публичен                              | dead-man: `503`, ако автоматизмът не е минал успешно през последните 26 ч                     |

Без токен `readyz` връща само `ok`/`degraded` — вътрешната диагностика не е за
пред публиката.

### `POST /api/csp-report`

Единственият маршрут без сесия по замисъл: докладите за нарушена
Content-Security-Policy се пращат от БРАУЗЪРА извън заявката, без бисквитки —
маршрут зад вход не би получил нищо.

Отговорът е винаги `204` с празно тяло, еднакъв за приет и за отхвърлен доклад:
различни отговори биха дали на изпращача карта на филтъра. Тялото се чете с
таван от 8 KiB, а от него излизат само две стойности от затворени множества —
името на директивата и произходът на блокирания ресурс. Пътят и заявката на
адреса се изхвърлят (носят номера на фактури и понякога чужди токени), нищо не
влиза в базата и нищо не влиза в одита.

Резултатът се вижда като брояч `erp_csp_violazioni_totale{direttiva,origine}` в
`/api/metrics`. Честотата е ограничена по адрес (`RATE_LIMIT_CSP`, 120/час).

---

## Известни пропуски спрямо документацията

Изброени нарочно, за да не се приемат за реализирани:

1. **XML за SDI** — генерира се (`GET /api/fatture/:id/xml`, FatturaPA 1.2.2),
   с ДДС **по аликвота** (`riepilogo`), име на файла по правилата на SDI и
   предварителна проверка на реквизитите (`?controlla=1` връща какво липсва, на
   италиански). Остава **извън** продукта: електронният подпис, самото
   изпращане към Sistema di Interscambio и conservazione a norma — те се правят
   през доставчика на клиента.

   **Границата за продажбата стои.** Продуктът „изготвя файла за подаване"; той
   не „издава електронни фактури" — виж [`docs/legale/README.md`](legale/README.md).

2. ~~**Съдържание, генерирано от ИИ**~~ — реализирано: `POST /api/ai/testo`
   (`src/lib/ai/testo.ts`) съставя описание на ред от оферта, обект на оферта и
   обобщение на намеса от бележките на техника. Регистърът на задачите е
   СЪРВЪРЕН, както при извличането: клиентът праща името на задачата и суровата
   си бележка, никога указание. Бележката влиза между ограждения, които не може
   да затвори (`pulisci`), изходът е ПРЕДЛОЖЕНИЕ и е редактируем, преди да влезе
   в полето. Одитът пази ФАКТА (кой, кога, коя задача, колко знака), не текста.
   Разкриването пред клиента е на страницата „Diritti dell'interessato" и се
   обявява отделно от четенето на документи — там навън излиза документ, тук
   текст, писан от оператора.
3. ~~**Верижен подпис на одита**~~ — реализиран (канон v3): всеки ред носи
   подписа на предходния, добавянето е сериализирано с `pg_advisory_xact_lock`
   по фирма, а подредбата е по монотонен `seq` (не по `createdAt` — две
   вписвания в една милисекунда се сортират произволно).
   `POST /api/audit/verifica` връща `corrotte` (променен ред), `catenaRotta`
   (изваден ред) и `conChiaveVecchia`.
4. ~~**Row-Level Security**~~ — реализиран (`prisma/migrations/…_row_level_security`,
   `src/lib/rls.ts`). Забележка за честност: обхватът се задава с `SET LOCAL` в
   транзакция (`conRls`), защото Prisma не връзва връзка за цялата HTTP заявка;
   заявка БЕЗ поискан обхват минава през политиката, тоест RLS покрива пътищата,
   които заявяват обхват (цялата CRUD фабрика), а не замества `filtroTenant`.
   Ролята на приложението не бива да е суперпотребител — `GET /api/readyz`
   (с `x-health-token`) показва `rls` и причината, ако не е активна.
5. ~~**Известяване по е-поща/PEC**~~ — реализирано. Автоматизмът за сроковете
   ЗАПИСВА известията в опашка (`notifiche`), а отделен процес
   (`npm run notifiche`, cron на 15 мин) ги праща — същото разделение като при
   webhook-ите и по същата причина: паднало пощенско реле не бива да проваля
   вдигането на самите срокове. Клиентът без SMTP не губи нищо: опашката се
   пълни и чака, а екранът „Integrazioni" го казва.

   Три неща, които не са подробност: **SMTP клиентът е наш** (`src/lib/posta/`,
   без зависимост), връзката е задължително шифрована (465 неявен TLS, 587
   STARTTLS — сървър без STARTTLS се отказва), а адрес с нов ред в него не
   стига до сокет (`indirizzoValido`) — това е инжекцията в SMTP. **Текстът е
   минимизиран** по чл. 5(1)(в) ОРЗД: матрикола, вид срок, дата, номер на
   документ и връзка — без имена на хора, без адреси, без суми. Известие,
   препратено по грешка, не казва нищо на този, който го получи.
   **Идемпотентността е в базата** (`@@unique([tenantId, chiave, destinatario])`),
   не в кода: cron в полунощ и ръчно натискане в осем сутринта дават едно
   известие, не две. Изпратените се чистят на 90 дни; чакащите и провалените —
   не, защото първото е задача, а второто е сигнал за сгрешен адрес.

6. ~~**Печат/PDF на документите**~~ — реализирано: `GET /api/{fatture,ddt,preventivi,
rapportini}/[id]/pdf` дават сървърно генериран документ (`src/lib/pdf/`), а
   `GET /api/impianti/[id]/libretto` — цялото досие на уредбата. Часът на
   започване на превоза (чл. 1, ал. 3 D.P.R. 472/1996) вече е структурирано поле
   (`inizioTrasporto`) и излиза върху товарителницата. Пълнотата на реквизитите
   се смята на сървъра (`src/lib/fiscale/ddt.ts`) и пътува заедно с документа в
   `GET /api/ddt/[id]` → `controllo: { problemi, avvisi }`. Часът е
   ПРЕДУПРЕЖДЕНИЕ, не блокер: ал. 3 изброява „датата", а часът идва от
   практиката — да го обявим за задължителен значи да наложим на клиента
   тълкуване, което нормата не изписва.
7. **Подаване към SDI.** Продуктът генерира и проверява XML-а и води пътя на
   документа (`statoSdi`, известия RC/NS/MC/NE/DT, петдневният срок за
   преиздаване), но НЕ подава сам: каналът (PEC, посредник или порталът на
   Agenzia delle Entrate) е избор на клиента и на неговия счетоводител.
   Подаването се вписва през `PATCH /api/fatture/[id]/sdi`; XML-ите се
   свалят на пакет, а квитанциите от посредника се внасят като файлове
   (`/api/sdi/*`) — пак без канал към SDI.
8. **Пакет за conservazione sostitutiva.** Задължителното десетгодишно
   съхранение по чл. 39 D.P.R. 633/1972 минава през акредитиран доставчик;
   продуктът пази документите и одита, но не произвежда пакета за него.
9. ~~**Ротация на `AUDIT_HMAC_KEY`**~~ — реализирана: `AUDIT_HMAC_KEY_PRECEDENTE`
   се приема САМО при проверка (никога при подписване), а проверката отчита кои
   редове още стоят на стария ключ (`conChiaveVecchia`).

---

## Публично API (v1)

За външни системи — счетоводен софтуер, портал на клиента. **Не** е същото като
вътрешните маршрути: автентикацията е с ключ, не със сесия, а полетата са
изричен подбор, за да не изтече вътрешна колона при следващата миграция.

Версията е **в пътя** (`/api/pubblica/v1/…`), не в заглавие: интеграцията се
пише веднъж и живее години, а „последната версия по подразбиране" я чупи
мълчаливо при следващия ни релийз.

### Автентикация

```
Authorization: Bearer ea_live_…
```

Ключът се създава от `/integrazioni` (ADMIN+) и се показва **веднъж** — в базата
стои само SHA-256 отпечатък. Правата (`ambiti`) са изричен избор; празен списък
значи **нищо**, не „всичко".

| Ambito           | Дава                            |
| ---------------- | ------------------------------- |
| `impianti:read`  | `GET /api/pubblica/v1/impianti` |
| `ordini:read`    | `GET /api/pubblica/v1/ordini`   |
| `fatture:read`   | `GET /api/pubblica/v1/fatture`  |
| `contratti:read` | (запазен)                       |
| `webhook:manage` | (запазен)                       |

`GET /api/pubblica/v1/impianti` (`?q=` — част от матрикулата) дава за всеки
импиант: id, matricola, marca, modello, stato, anno, indirizzo, portata,
persone, fermate, prossimaRevisione и condominio (nome, citta). portata,
persone и fermate са добавени за Rilievi („Cerca nel gestionale“, етап 3 на
`docs/spec/rilievi.md`) — само добавяне към договора на v1.

Разликата между **401** и **403** е нарочна: 401 значи „ключът не е валиден"
(непознат, отменен, изтекъл — нарочно неразличими, за да не се изброяват
съществуващи ключове), 403 значи „ключът е истински, но няма това право".

### Webhooks

Абонамент за събитие вместо периодично питане. Всяка доставка носи:

| Заглавие          | Съдържа                                         |
| ----------------- | ----------------------------------------------- |
| `x-erp-event`     | името на събитието                              |
| `x-erp-delivery`  | идентификатор на доставката (за идемпотентност) |
| `x-erp-timestamp` | Unix секунди                                    |
| `x-erp-signature` | HMAC-SHA256 на `timestamp.corpo` с тайната      |

Проверката отстрани:

```js
const atteso = crypto
  .createHmac("sha256", segreto)
  .update(`${timestamp}.${corpoGrezzo}`)
  .digest("hex");
// timingSafeEqual + прозорец от 5 минути срещу преиграване
```

Времевата отметка влиза **в подписания низ**, не само в заглавие — иначе старо
валидно известие се преиграва с нова отметка.

**Доставката се повтаря** с експоненциално изчакване (таван един час, с
разсейване) до 8 опита. 4xx (освен 408 и 429) не се повтаря: „получателят не
иска това" не се оправя с натрапване. След 20 поредни неуспеха абонаментът се
спира сам — мъртъв получател не се чука вечно.

Известията се **записват** в транзакцията на операцията и се **пращат** от
автоматизъм (`npm run webhook`, cron на 5 минути). Иначе паднал получател би
провалял смяната на статуса — тоест чужд сървър би решавал дали фактурата ни ще
се издаде.

Адресът трябва да е **HTTPS** и **публичен**: `localhost`, частните диапазони и
`169.254.169.254` се отказват (SSRF).

## Отчет за рентабилност

`GET /api/report/redditivita?per=contratto|impianto&da=&a=` (DIREZIONE+).

Приход (фактурирано без ДДС) срещу преки разходи: часове × цена на час на
техника, вложени материали × доставна цена, платено на котимисти.

**Липсваща цена НЕ се брои за нула**, а за неизвестна и се отчита отделно
(`oreSenzaCosto`, `materialiSenzaCosto`, `completo`). Нулата прави договора да
изглежда печеливш точно когато данните липсват — най-честият случай в началото.

Това е **марж на приноса**, не печалба: косвените разходи (наем, застраховки,
автопарк, администрация) не влизат. Числото служи за сравнение между договори и
импианти, не за деклариране — отговорът си носи тази бележка в полето `nota`.
