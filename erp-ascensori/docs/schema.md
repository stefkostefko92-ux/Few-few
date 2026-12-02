# Модел на данните

40 таблици, 26 енумерации. Диаграмата показва връзките, не всяко поле — за
пълния текст на схемата виж [`prisma/schema.prisma`](../prisma/schema.prisma).

## Общо устройство

Три пласта, които не се смесват:

1. **Служебен** — `Tenant`, `User`, `AuditLog`, `AutomatismoRun`. Носи достъпа,
   изолацията между фирмите и следата от операциите.
2. **Анагрифики** — кой и какво съществува: `Condominio`, `Amministratore`,
   `Impianto`, `Dipendente`, `Automezzo`, `Cottimista`, `Squadra`,
   `ArticoloMagazzino`. Дълъг живот, рядка промяна, никога не се трият когато са
   референцирани — деактивират се.
3. **Документи** — какво се е случило: `Preventivo` → `OrdineLavoro` → `Fattura`
   и `Ddt`, всеки със своите редове. Кратък живот на чернова, после стават
   неизменими по състояние.

Всички бизнес-таблици носят `tenantId` (виж [ADR 0004](adr/0004-multi-tenant-obshta-shema.md)).

## Ядро — импиант и обкръжението му

```mermaid
erDiagram
    Tenant ||--o{ User : "потребители"
    Tenant ||--o{ Impianto : "импианти"
    Condominio ||--o{ Impianto : "се намира в"
    Amministratore ||--o{ Condominio : "администрира"
    Impianto ||--o{ ScadenzaImpianto : "законови срокове"
    Impianto ||--o{ ImpiantoMedia : "снимки и документи"
    Impianto ||--o{ AssegnazioneTecnico : "назначени техници"
    Dipendente ||--o{ AssegnazioneTecnico : "техник"
    Squadra ||--o{ Dipendente : "състав"
    User ||--o{ AuditLog : "автор на операцията"
```

Импиантът е центърът на домейна: всичко останало отговаря на въпроса „чий е,
къде е, кой го поддържа и кога изтича нещо по него“.

## Активен цикъл

```mermaid
erDiagram
    Preventivo ||--o{ VocePreventivo : "редове"
    Preventivo ||--o| OrdineLavoro : "одобрената оферта ражда ордин"
    Impianto ||--o{ Preventivo : "за импиант"
    Amministratore ||--o{ Preventivo : "за клиент"
    OrdineLavoro ||--o{ StoricoStato : "история на статусите"
    OrdineLavoro ||--o{ Fattura : "фактурира се"
    OrdineLavoro ||--o{ Ddt : "придружава се от"
    Impianto ||--o{ OrdineLavoro : "върху импиант"
    Dipendente ||--o{ OrdineLavoro : "техник"
    Cottimista ||--o{ OrdineLavoro : "външен изпълнител"
    Squadra ||--o{ OrdineLavoro : "екип"
    Fattura ||--o{ VoceFattura : "редове"
    Ddt ||--o{ RigaDdt : "редове"
```

Потокът е `Preventivo → OrdineLavoro → Fattura` (+ `Ddt` за доставките).
`StoricoStato` пази всеки преход на ордина — записва се **в същата транзакция**
като самия преход, заедно с одит ред `STATE_CHANGE`.

## Склад

```mermaid
erDiagram
    ArticoloMagazzino ||--o{ MovimentoMagazzino : "движения"
    OrdineLavoro ||--o{ MovimentoMagazzino : "изписване по ордин"
    ArticoloMagazzino ||--o{ VocePreventivo : "артикул в оферта"
    ArticoloMagazzino ||--o{ VoceFattura : "артикул във фактура"
    Automezzo ||--o{ GiacenzaAutomezzo : "наличност в буса"
    ArticoloMagazzino ||--o{ GiacenzaAutomezzo : "по бусове"
    Automezzo ||--o{ MovimentoMagazzino : "движение в буса"
    Dipendente ||--o| User : "акаунтът на служителя"
```

Наличността в буса (`GiacenzaAutomezzo`) се движи по същото правило: трансфер
централен ↔ бус е ДВЕ движения с общ `trasferimentoId`, `automezzoId = null`
значи централният склад.

`ArticoloMagazzino.giacenza` е **производна**: не се пише директно от нито един
маршрут, а се движи само през `MovimentoMagazzino`, в транзакция и с условен
запис (две едновременни изписвания не могат да я вкарат в минус).

## Служебни таблици

```mermaid
erDiagram
    AuditLog {
        string azione
        string entita
        string entitaId
        json dettagli "имена на полета, не стойности"
        string ip
        string hmac "подпис на редицата"
        int versioneFirma
    }
    AutomatismoRun {
        string nome "scadenze | webhook | notifiche | contratti | retention"
        datetime iniziatoAt
        string esito "IN_CORSO | OK | ERRORE"
        json dettagli "агрегати, никога лични данни"
    }
    Notifica {
        enum tipo "SCADENZA_IMPIANTO | SCADENZA_AUTOMEZZO | FATTURA_SCADUTA | PREVENTIVO_SCADUTO"
        string chiave "идемпотентен: scadenza-impianto:ID:90"
        string destinatario
        string corpo "матрикола, срок, връзка — без имена и суми"
        enum stato "IN_ATTESA | INVIATA | FALLITA"
        int tentativi
        datetime prossimoTentativo
    }
```

`AuditLog` е неизменим по съдържание ([ADR 0002](adr/0002-nezimenim-odit-hmac.md));
`AutomatismoRun` е следата, по която `/api/healthz/automatismi` разбира, че cron-ът
е жив, и по която прочистването отчита какво е изтрило.

`Notifica` е ОПАШКА, не дневник на изпратеното: автоматизмът за сроковете я
пълни в своята транзакция, а друг процес я праща. Уникалността
`(tenantId, chiave, destinatario)` е това, което прави повторното пускане
безопасно. Съдържанието е минимизирано нарочно — известието минава през чуждо
реле и остава в нечия кутия завинаги (чл. 5(1)(в) ОРЗД).

## Енумерации

| Енумерация                         | Стойности                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------------ |
| `UserRole`                         | MASTER · ADMIN · DIREZIONE · RESPONSABILE · TECNICO · OPERATORE · CLIENTE                        |
| `StatoImpianto`                    | ATTIVO · FERMO · MANUTENZIONE · FUORI_SERVIZIO · DISMESSO                                        |
| `StatoOrdine`                      | BOZZA · EMESSO · CONFERMATO · IN_LAVORO · SOSPESO · COMPLETATO · CHIUSO · CONTESTATO · ANNULLATO |
| `PrioritaOrdine`                   | ORDINARIA · URGENTE · EMERGENZA                                                                  |
| `StatoPreventivo`                  | BOZZA · INVIATO · APPROVATO · RIFIUTATO · SCADUTO                                                |
| `TipoFattura`                      | EMESSA · RICEVUTA                                                                                |
| `StatoFattura`                     | BOZZA · EMESSA · INVIATA · PAGATA · SCADUTA · STORNATA                                           |
| `TipoAmministratore`               | PERSONA_FISICA · SOCIETA                                                                         |
| `TipoDipendente`, `TipoCottimista` | по документацията                                                                                |
| `TipoMagazzino`                    | по документацията                                                                                |
| `TipoMovimento`                    | ENTRATA · USCITA · RETTIFICA                                                                     |
| `TipoDocumento`                    | по документацията                                                                                |
