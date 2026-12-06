import type { Messages } from './it';
import { billingBg } from './billing.bg';
import { contractBg } from './contract.bg';
import { noticeBg } from './notice.bg';
import { deadlinesBg } from './deadlines.bg';
import { tachoBg } from './tacho.bg';
import { documentsBg } from './documents.bg';
import { invoicesBg } from './invoices.bg';
import { marginBg } from './margin.bg';
import { portalBg } from './portal.bg';
import { mapBg } from './map.bg';
import { assignBg } from './assign.bg';
import { deliveriesBg } from './deliveries.bg';
import { reportsBg } from './reports.bg';
import { registryImportBg } from './registry-import.bg';
import { routeBg } from './route.bg';
import { commesseBg } from './commesse.bg';
import { planningBg } from './planning.bg';
import { stopDetailBg } from './stop-detail.bg';
import { readReceiptsBg } from './read-receipts.bg';
import { depotBg } from './depot.bg';
import { fuelBg } from './fuel.bg';
import { payrollBg } from './payroll.bg';
import { absencesBg } from './absences.bg';
import { trasferteBg } from './trasferte.bg';
import { maintenanceBg } from './maintenance.bg';
import { paymentsBg } from './payments.bg';
import { etaBg } from './eta.bg';
import { teleBg } from './telematics.bg';
import { masterBg } from './master.bg';
import { tripsBg } from './trips.bg';
import { teamBg } from './team.bg';
import { setupBg } from './setup.bg';
import { tariffsBg } from './tariffs.bg';
import { optimizeBg } from './optimize.bg';
import { palletsBg } from './pallets.bg';
import { fuelTollBg } from './fueltoll.bg';
import { integrationsBg } from './integrations.bg';
import { sdiBg } from './sdi.bg';
import { aiBg } from './ai.bg';

export const bg: Messages = {
  appName: 'Rotta',
  'common.save': 'Запази',
  'common.cancel': 'Отказ',
  'common.close': 'Затвори',
  'common.loading': 'Зарежда се…',
  'common.pageFailed':
    'Страницата не можа да се зареди: вероятно е излязла нова версия на Rotta. Презаредете, за да я обновите.',
  'common.reload': 'Презареди',
  'common.retry': 'Опитай пак',
  'common.add': 'Добави',
  'common.edit': 'Промени',
  'common.copy': 'Копирай',
  'common.copied': 'Копирано',
  'common.copyFailed': 'Копирането не стана: маркирайте линка и го копирайте ръчно.',
  'common.done': 'Готово',
  'common.none': 'Няма',
  'common.optional': 'по желание',
  'common.search': 'Търси',
  'common.noMatches': 'Няма резултати за „{q}“.',
  'error.generic': 'Нещо не стана. Опитай пак след малко.',
  'error.offline': 'Няма връзка със сървъра.',
  'error.forbidden': 'Ролята ти не позволява това.',
  'error.notFound': 'Не е намерено: може колега да го е махнал.',
  'error.validation': 'Провери отбелязаните полета.',
  'error.expired': 'Абонаментът е изтекъл: данните се четат, но не се променят.',
  'error.rateLimited': 'Твърде много опити. Изчакай минута и опитай пак.',

  'login.title': 'Вход в офиса',
  'login.lead': 'Планирай курсовете и следи доставките за деня.',
  'login.language': 'Език',
  'login.email': 'Имейл',
  'login.password': 'Парола',
  'login.submit': 'Влез',
  'login.working': 'Влизане…',
  'login.err.invalid': 'Грешен имейл или парола.',
  'login.err.noOffice': 'Този акаунт няма достъп до офиса. Шофьорите ползват приложението Rotta.',
  'login.err.changePassword': 'Този акаунт е с временна парола: първо я смени от приложението.',
  'login.err.rate': 'Твърде много опити. Опитай пак след няколко минути.',
  'totp.title': 'Код за потвърждение',
  'totp.lead': 'Отвори приложението за удостоверяване и въведи 6-цифрения код.',
  'totp.setupTitle': 'Включи потвърждението в две стъпки',
  'totp.setupLead':
    'Сканирай кода с приложение за удостоверяване (например Google Authenticator) и въведи кода, който се появи.',
  'totp.code': 'Код',
  'totp.submit': 'Потвърди',
  'totp.manualKey': 'Не можеш да сканираш кода? Въведи този ключ в приложението:',
  'totp.back': 'Назад',
  'totp.err': 'Невалиден или вече ползван код. Изчакай следващия и опитай пак.',

  'nav.today': 'Днес',
  'nav.plan': 'План',
  'nav.trips': 'Курсове',
  'nav.drivers': 'Шофьори',
  'nav.fleet': 'Превозни средства',
  'nav.customers': 'Клиенти',
  'nav.settings': 'Настройки',
  'nav.logout': 'Изход',
  'nav.group.work': 'Работа',
  'nav.group.talk': 'Комуникация',
  'nav.group.records': 'Регистри',
  'nav.group.checks': 'Контрол',
  'nav.group.admin': 'Финанси',
  'nav.group.account': 'Акаунт',
  'live.on': 'На живо',
  'live.off': 'Свързване…',
  'company.switch': 'Смени фирмата',

  'date.prev': 'Предишен ден',
  'date.next': 'Следващ ден',
  'date.today': 'Днес',
  'date.weekPrev': 'Предишна седмица',
  'date.weekNext': 'Следваща седмица',
  'date.thisWeek': 'Тази седмица',

  'board.title': 'Днес',
  'board.stopsDone': 'приключени спирки',
  'board.late': 'закъснели',
  'board.failed': 'с проблем',
  'board.onRoad': 'шофьори на път',
  'board.empty': 'Няма курсове за този ден.',
  'board.noDriver': 'Без шофьор',
  'board.noVehicle': 'Без превозно средство',
  'board.liveHidden': 'Състоянието на курса виждат само ролите, избрани от собственика.',

  'fleet.title': 'Превозни средства',
  'fleet.vehicles': 'Влекачи',
  'fleet.trailers': 'Ремаркета',
  'fleet.plate': 'Рег. номер',
  'fleet.description': 'Описание',
  'fleet.new': 'Добави превозно средство',
  'fleet.empty': 'Още няма превозни средства.',
  'fleet.plateHint': 'От 2 до 15 знака: латински букви, цифри, интервали или тирета.',
  'fleet.err.plate': 'Невалиден номер: от 2 до 15 латински букви, цифри, интервали или тирета.',
  'fleet.err.PLATE_EXISTS': 'Този номер вече е регистриран.',

  'customers.title': 'Клиенти',
  'customers.new': 'Нов клиент',
  'customers.empty': 'Още няма клиенти.',
  'customers.name': 'Наименование',
  'customers.vat': 'ДДС номер',
  'customers.email': 'Имейл',
  'customers.phone': 'Телефон',
  'customers.address': 'Адрес',
  'customers.podEmail': 'Изпращай доказателството за доставка по имейл',
  'customers.podEmailLead':
    'След всяка доставка клиентът получава PDF с подписа и снимките на адреса по-горе.',
  'nav.km': 'Км',
  'nav.master': 'Мастър',
  'sub.trial': 'Безплатна проба до {at}.',
  'sub.soon': 'Абонаментът изтича на {at}.',
  'sub.expired':
    'Абонаментът изтече на {at}: можеш да виждаш и изнасяш данните, но не и да добавяш нови.',
  'customers.search': 'Търси клиент',

  'export.title': 'Изнеси всички данни',
  'export.lead': 'Архив с всички данни на фирмата (Data Act). Сваля се веднъж, до 24 часа.',
  'export.start': 'Подготви архива',
  'export.QUEUED': 'На опашка…',
  'export.RUNNING': 'Подготвя се…',
  'export.READY': 'Готов за сваляне',
  'export.FAILED': 'Не успя. Опитай пак.',
  'export.download': 'Свали',
  'export.downloaded': 'Свален.',
  'nav.messages': 'Съобщения',
  'chat.title': 'Съобщения',
  'chat.pick': 'Избери шофьор, за да прочетеш съобщенията.',
  'chat.empty': 'Няма съобщения. Напиши първото.',
  'chat.none': 'Още няма шофьори.',
  'chat.placeholder': 'Пиши на {name}…',
  'chat.send': 'Изпрати',
  'chat.readOnly': 'Ролята ти може само да чете съобщенията.',
  'chat.read': 'Прочетено',
  'chat.delivered': 'Изпратено',
  'chat.inactive': 'Деактивиран шофьор: вече не получава съобщения.',
  'chat.retention': 'Съобщенията се изтриват сами след 90 дни.',
  'chat.unread': '{n} непрочетени',
  'chat.unread.one': '{n} непрочетено',
  'chat.open': 'Пиши на шофьора',
  'chat.sendFailed': 'Съобщението не е изпратено. Опитай пак.',
  'chat.keys': 'Enter изпраща съобщението, Shift+Enter минава на нов ред.',
  ...masterBg,
  ...tripsBg,
  ...teamBg,
  ...setupBg,
  ...tariffsBg,
  ...optimizeBg,
  ...palletsBg,
  ...fuelTollBg,
  ...integrationsBg,
  ...sdiBg,
  ...aiBg,
  ...billingBg,
  ...contractBg,
  ...noticeBg,
  ...deadlinesBg,
  ...tachoBg,
  ...documentsBg,
  ...invoicesBg,
  ...marginBg,
  ...portalBg,
  ...mapBg,
  ...assignBg,
  ...deliveriesBg,
  ...reportsBg,
  ...registryImportBg,
  ...routeBg,
  ...commesseBg,
  ...planningBg,
  ...stopDetailBg,
  ...readReceiptsBg,
  ...depotBg,
  ...fuelBg,
  ...payrollBg,
  ...absencesBg,
  ...trasferteBg,
  ...maintenanceBg,
  ...paymentsBg,
  ...etaBg,
  ...teleBg,
};
