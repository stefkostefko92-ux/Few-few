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
