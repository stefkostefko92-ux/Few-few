import type { contractIt } from './contract.it';

export const contractBg: Record<keyof typeof contractIt, string> = {
  'contract.button': 'Договор',
  'contract.blank': 'Договор за фирма, която още не е създадена',
  'contract.title': 'Договор за абонамент',
  'contract.titleFor': 'Договор — {name}',
  'contract.lead':
    'Данните на Carbon Stealth VCC вече са в договора: попълнете само фирмата клиент. PDF-ът съдържа условията, договора по чл. 28 GDPR и местата за подпис.',
  'contract.ragioneSociale': 'Име на фирмата',
  'contract.partitaIva': 'ДДС номер или ЕИК',
  'contract.partitaIvaHint':
    'Напр. IT01234567890; за български фирми без ДДС регистрация — ЕИК от 9 цифри.',
  'contract.sedeLegale': 'Седалище и адрес на управление (пълен)',
  'contract.codiceFiscale': 'Данъчен код (ако е различен)',
  'contract.email': 'Имейл',
  'contract.pec': 'PEC (по избор)',
  'contract.rappresentante': 'Законен представител',
  'contract.qualifica': 'В качеството на',
  'contract.download': 'Свали договора (PDF)',
  'contract.err':
    'Проверете данните: ДДС номерът трябва да е от ЕС, с кода на държавата, или български ЕИК.',
  'contract.useBuiltIn': 'Използвай текстовете на Rotta (версия {version})',

  'closure.title': 'Край на договора',
  'closure.lead':
    'Поискайте края на договора: 60 дни още можете да изнесете данните и да минете към друг доставчик; после всички данни на фирмата се изтриват. Дотогава можете да отмените.',
  'closure.name': 'Напишете името на фирмата: {name}',
  'closure.request': 'Поискай края на договора',
  'closure.scheduled':
    'Краят е поискан: данните ще бъдат изтрити на {at}. Първо изнесете каквото ви трябва.',
  'closure.cancel': 'Отмени края на договора',
  'closure.err.name': 'Името не съвпада.',
  'closure.err.reauth': 'Грешна парола или код.',
  'closure.err.already': 'Краят на договора вече е поискан.',
};
