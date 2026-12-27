// backend/src/lib/dmPurposes.js
// К11.1 (docs/AGENCY_REMOVAL_SPEC.md) — ЛС само с цел.
//
// Защо: личното съобщение от бота трябва да е очаквано и свързано с услугата
// (Discord Developer Policy). Досега `dmUser` приемаше всякакъв получател и
// всякакво съдържание — единствената защита беше `x-bot-secret`. Тази карта е
// ЕДИНСТВЕНИЯТ списък с разрешени цели; ботът приема точно същите ключове
// (паритетен тест между пакетите), а статичният гейт в
// `__tests__/dmPurposes.test.js` брои кой файл праща ЛС и с каква цел.
//
// `recipient` казва кой ЕДИНСТВЕНО може да получи ЛС с тази цел:
//   server_owner             — собственикът на сървъра от `serverId`;
//   ticket_assignee_or_owner — назначеният на тикета, а без назначен —
//                              собственикът на сървъра на тикета;
//   main_owner               — `MAIN_OWNER_ID` (собственикът на продукта).
//
// Нова цел = нов ред тук + в бота + в ALLOWED на гейта + в docs/DISCORD_COMPLIANCE.md.
// Картата е дълбоко замразена: цел не може да се добави в движение.
export const DM_PURPOSES = Object.freeze({
  PAYMENT_FAILED: Object.freeze({ recipient: "server_owner" }),
  PREMIUM_OFF_DUNNING: Object.freeze({ recipient: "server_owner" }),
  PREMIUM_ENDED: Object.freeze({ recipient: "server_owner" }),
  SCA_REQUIRED: Object.freeze({ recipient: "server_owner" }),
  SLA_BREACH: Object.freeze({ recipient: "ticket_assignee_or_owner" }),
  SECURITY_ALERT: Object.freeze({ recipient: "main_owner" }),
});
