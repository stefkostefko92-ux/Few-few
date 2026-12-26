import type { documentsIt } from './documents.it';

export const documentsBg: Record<keyof typeof documentsIt, string> = {
  'settings.company': 'Данни на фирмата',
  'company.lead':
    'Излизат като превозвач в товарителницата и в CMR. ДДС номерът се сменя от абонамента.',
  'company.name': 'Име в Rotta',
  'company.vatNumber': 'ДДС номер',
  'company.legalName': 'Наименование',
  'company.taxCode': 'Codice fiscale',
  'company.address': 'Адрес',
  'company.postalCode': 'Пощенски код',
  'company.city': 'Населено място',
  'company.province': 'Провинция',
  'company.country': 'Държава (ISO, 2 букви)',
  'company.phone': 'Телефон',
  'company.email': 'Имейл',
  'company.pec': 'PEC',
  'company.alboNumber': 'Номер в Albo autotrasportatori',
  'company.save': 'Запази данните на фирмата',
  'company.saved': 'Данните на фирмата са запазени.',
  'company.err.INFO_CONTACT_MISSING':
    'Модулът „Присъствие“ ползва този имейл или PEC като контакт за правата на шофьорите: първо въведи контакт за поверителност в Настройки → Заплати.',
  'company.invalid': 'Провери отбелязаните полета: {fields}.',
  'company.err.taxCode':
    'Невалиден данъчен код: 11 цифри за фирма, 16 знака за лице. Провери и последния знак.',
  'company.err.iban':
    'Невалиден IBAN: провери цифрите (италианският е 27 знака, напр. IT60 X054 …).',
  'company.err.province': 'Напиши съкращението на провинцията, напр. MI.',
  'company.err.postalCode': 'Италианският пощенски код е 5 цифри.',
  'company.err.country': 'Две букви, напр. IT.',
  'company.err.email': 'Невалиден имейл адрес.',
  'company.err.reaOffice': 'Съкращението на провинцията на търговската камара, напр. MI.',
  'company.err.other': 'Невалидна стойност.',
  'editor.cmr': 'Данни за товарителницата / CMR',
  'editor.cmrHint':
    'Ако са празни, изпращачът е предишното натоварване в курса, а получателят е тази спирка. Празните полета се попълват на ръка на листа.',
  'editor.consignorName': 'Изпращач',
  'editor.consignorAddress': 'Адрес на изпращача',
  'editor.consigneeName': 'Получател (ако е друг)',
  'editor.packaging': 'Опаковка',
  'editor.marks': 'Марки и номера',
  'editor.weightKg': 'Бруто тегло (кг)',
  'editor.dangerousGoods': 'Опасни товари (номер по ООН и наименование)',
  'detail.consignment': 'Товарителница (PDF)',
  'detail.documents': 'Документи за превоза',
  'detail.documentsLead':
    'Товарителницата се печата в три оригинала; става CMR, когато натоварването и доставката са в различни държави.',
  'detail.eftiJson': 'Данни за eFTI платформа (JSON)',
  'detail.eftiNote':
    'Rotta не е сертифицирана eFTI платформа: файлът е за обмен със сертифицирана платформа.',
};
