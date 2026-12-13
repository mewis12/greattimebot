'use strict';

const db = require('../shared/db');
const { botFetch } = require('./discord');
const DAY = 86400000;
const LIMIT = 1000;
const labels = {
  channelCreate:'Канал создан',channelDelete:'Канал удалён',channelUpdate:'Канал изменён',
  roleCreate:'Роль создана',roleDelete:'Роль удалена',roleUpdate:'Роль изменена',
  memberRole:'Роли участника изменены',memberBan:'Блокировка участника',memberUnban:'Блокировка снята',
  memberKick:'Участник исключён',webhookUpdate:'Изменение вебхука',guildUpdate:'Сервер изменён',
  anticrash:'Срабатывание Anti-Crash',ban:'Блокировка',unban:'Разблокировка',kick:'Исключение',
  mute:'Мут выдан',unmute:'Мут снят'
};

async function loadMembers(id, present) {
  if (!present) return null;
  try {
    const res = await botFetch('/guilds/'+id+'?with_counts=true', {signal: AbortSignal.timeout(3500)});
    if (res.ok) {
      const n = (await res.json()).approximate_member_count;
      if (Number.isInteger(n)) return n;
    }
  } catch { /* Optional Discord statistics must not block editing. */ }
  return null;
}

async function recent(table, id, since) {
  try {
    const columns = table === 'tickets' ? 'created_at' : 'created_at,type';
    const result = await db.supabase.from(table).select(columns,{count:'exact'})
      .eq('guild_id',id).gte('created_at',since).order('created_at',{ascending:false})
      .limit(LIMIT).abortSignal(AbortSignal.timeout(4500));
    if (result.error || !result.data) return null;
    return {rows:result.data, partial:result.count > result.data.length};
  } catch { return null; }
}

function series(rows, start) {
  if (!rows) return null;
  const totals = Array(30).fill(0);
  for (const row of rows) {
    const index = Math.floor((Number(row.created_at) - start) / DAY);
    if (index >= 0 && index < totals.length) totals[index]++;
  }
  return totals;
}

async function loadOverview(id, present) {
  const start = (Math.floor(Date.now()/DAY)-29)*DAY;
  const [members, logs, tickets] = await Promise.all([
    loadMembers(id,present), recent('action_logs',id,start), recent('tickets',id,start)
  ]);
  const events = logs?.rows.slice(0,40).map(row=>({
    label: Object.hasOwn(labels,row.type) ? labels[row.type] : 'Действие на сервере',
    icon: row.type === 'anticrash' ? 'ShieldCheck' : 'Activity',
    date: new Date(Number(row.created_at)).toLocaleString('ru-RU',{timeZone:'UTC',day:'2-digit', month:'short',hour:'2-digit',minute:'2-digit'})
  }));
  return {
    members, events, start,
    metrics:[
      ['События','Activity',series(logs?.rows,start),logs?.partial],
      ['Anti-Crash','ShieldCheck',series(logs?.rows.filter(r=>r.type==='anticrash'),start),logs?.partial],
      ['Новые тикеты','Ticket',series(tickets?.rows,start),tickets?.partial]
    ]
  };
}

module.exports = { loadMembers, loadOverview, series };
