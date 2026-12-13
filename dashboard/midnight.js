'use strict';

// Keys match the existing form anchors as well as post-save redirects.
const modules = [
  ['moderation', 'Модерация', 'Gavel', 'Фильтры чата и наказания', 'Защита'],
  ['welcome', 'Приветствия', 'Hand', 'Сообщения о входе и выходе', 'Участники'],
  ['xp', 'Опыт и уровни', 'Trophy', 'Награды за активность', 'Активности'],
  ['anticrash', 'Anti-Crash', 'ShieldCheck', 'Каналы, роли и доверенные участники', 'Защита'],
  ['tickets', 'Тикеты', 'Ticket', 'Обращения и каналы поддержки', 'Общение'],
  ['giveaways', 'Розыгрыши', 'Gift', 'Призы, условия и победители', 'Активности'],
  ['backup', 'Резервные копии', 'DatabaseBackup', 'Снимки структуры сервера', 'Защита'],
  ['staff', 'Роли команды', 'ContactRound', 'Права на команды модерации', 'Участники'],
  ['autorole', 'Автороли', 'UserRoundPlus', 'Выдача ролей новым участникам', 'Участники'],
  ['reactionroles', 'Роли по реакции', 'SmilePlus', 'Выбор ролей через эмодзи', 'Участники'],
  ['connectionroles', 'Связанные роли', 'Workflow', 'Выдача групп ролей', 'Участники'],
  ['stickyroles', 'Возврат ролей', 'RotateCcw', 'Роли при повторном входе', 'Участники'],
  ['counters', 'Счётчики', 'ChartNoAxesColumn', 'Статистика в названиях каналов', 'Активности'],
  ['customcommands', 'Свои команды', 'Terminal', 'Команды с готовыми ответами', 'Общение'],
  ['messages', 'Ответы бота', 'MessagesSquare', 'Тексты подсказок и ошибок', 'Общение'],
  ['webhook', 'Вебхуки', 'Webhook', 'Публикации от имени сервера', 'Общение'],
  ['logging', 'Журнал событий', 'ScrollText', 'Запись действий и изменений', 'Система'],
  ['general', 'Общие настройки', 'Settings2', 'Префикс команд сервера', 'Система']
].map(([key, title, icon, description, group]) => ({key, title, icon, description, group}));

const rules = [
  ['Каналы и роли', [
    ['channelCreate', 'Создание каналов', 'Hash'], ['channelDelete', 'Удаление каналов', 'Hash'], ['channelUpdate','Изменение каналов','PencilLine'],
    ['roleCreate', 'Создание ролей', 'BadgePlus'], ['roleDelete','Удаление ролей','BadgeMinus'], ['roleUpdate','Изменение ролей','ContactRound'],
    ['memberRoleUpdate','Выдача опасных прав','BadgeAlert']
  ]],
  ['Участники', [
    ['memberKick','Исключение участников','UserRoundMinus'], ['memberPrune','Массовое исключение','UsersRound'],
    ['memberBanAdd','Блокировка участников','Ban'], ['botAdd','Добавление ботов','Bot']
  ]],
  ['Сервер', [
    ['guildUpdate','Изменение сервера','Settings2'], ['webhookDelete','Удаление вебхуков','Webhook'],
    ['webhookUpdate','Изменение вебхуков','Webhook']
  ]]
];

function icon(name, size = 18) {
  if (!/^[a-zA-Z0-9]+$/.test(name) || !Number.isInteger(size)) return '';
  return '<svg class="ico" width="'+size+'" height="'+size+'" aria-hidden="true"><use href="/icons.svg#'+name+'"/></svg>';
}

module.exports = { modules, rules, icon, number: value => value == null ? '—' : value.toLocaleString('ru-RU') };
