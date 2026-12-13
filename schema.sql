-- ============================================================
-- Схема для Supabase (Postgres).
-- Запусти этот SQL один раз: Supabase → SQL Editor → New query → Run.
-- ============================================================

create table if not exists guild_settings (
  guild_id   text primary key,
  data       jsonb  not null default '{}'::jsonb,
  updated_at bigint not null default 0
);

create table if not exists warnings (
  id         bigserial primary key,
  guild_id   text   not null,
  user_id    text   not null,
  moderator  text   not null,
  reason     text,
  created_at bigint not null
);
create index if not exists warnings_guild_user_idx on warnings (guild_id, user_id);

create table if not exists tickets (
  id         bigserial primary key,
  guild_id   text   not null,
  channel_id text   not null,
  user_id    text   not null,
  status     text   not null default 'open',
  created_at bigint not null,
  closed_at  bigint
);
create index if not exists tickets_open_idx on tickets (guild_id, user_id, status);

create table if not exists reaction_roles (
  id         bigserial primary key,
  guild_id   text not null,
  message_id text not null,
  emoji      text not null,
  role_id    text not null,
  max_roles  int  not null default 0   -- лимит ролей на пользователя с этого поста (0 = без лимита)
);
create index if not exists reaction_roles_msg_idx on reaction_roles (message_id, emoji);
-- Если таблица уже создана раньше — добавить колонку:
alter table reaction_roles add column if not exists max_roles int not null default 0;

-- ============================================================
-- XP-система
-- ============================================================
create table if not exists xp (
  guild_id   text   not null,
  user_id    text   not null,
  xp         bigint not null default 0,
  level      int    not null default 0,
  updated_at bigint not null default 0,
  daily_claimed_at bigint,
  primary key (guild_id, user_id)
);
-- Для существующих инсталляций: таймер Daily Rewards хранится рядом с XP.
alter table xp add column if not exists daily_claimed_at bigint;
create index if not exists xp_leaderboard_idx on xp (guild_id, xp desc);
-- Потолок уровня: XP после 100-го уровня продолжает копиться, но старые
-- строки и новые записи больше не получают уровень выше 100.
update xp set level = 100 where level > 100;

-- История изменений XP (для аудита: кто и за что начислил/снял).
create table if not exists xp_history (
  id         bigserial primary key,
  guild_id   text   not null,
  user_id    text   not null,
  delta      bigint not null,
  reason     text,
  actor      text,
  created_at bigint not null
);
create index if not exists xp_history_idx on xp_history (guild_id, user_id, created_at desc);

-- ============================================================
-- Daily Rewards: атомарная выдача XP и защита от гонок.
-- ============================================================
create or replace function public.claim_daily_reward(
  p_guild_id text,
  p_user_id text,
  p_reward bigint,
  p_cooldown_ms bigint,
  p_level_base_xp numeric,
  p_level_exponent numeric,
  p_now_ms bigint
)
returns table(
  claimed boolean,
  old_xp bigint,
  old_level int,
  xp bigint,
  level int,
  claimed_at bigint,
  next_claim_at bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_xp bigint;
  v_old_level int;
  v_last bigint;
  v_new_xp bigint;
  v_new_level int;
begin
  if p_reward < 0 or p_cooldown_ms <= 0 or p_level_base_xp <= 0 or p_level_exponent <= 0 then
    raise exception 'Некорректные параметры Daily Rewards';
  end if;

  -- Создание строки и блокировка одной и той же строки сериализуют параллельные !daily.
  insert into xp(guild_id, user_id, xp, level, updated_at, daily_claimed_at)
    values (p_guild_id, p_user_id, 0, 0, p_now_ms, null)
    on conflict (guild_id, user_id) do nothing;

  select x.xp, x.daily_claimed_at
    into v_old_xp, v_last
    from xp x
   where x.guild_id = p_guild_id and x.user_id = p_user_id
   for update;

  v_old_level := case
    when v_old_xp < p_level_base_xp then 0
    else least(100, floor(power(v_old_xp::numeric / p_level_base_xp, 1 / p_level_exponent))::int)
  end;

  if v_last is not null and v_last + p_cooldown_ms > p_now_ms then
    return query select false, v_old_xp, v_old_level, v_old_xp, v_old_level,
      v_last, v_last + p_cooldown_ms;
    return;
  end if;

  v_new_xp := v_old_xp + p_reward;
  v_new_level := case
    when v_new_xp < p_level_base_xp then 0
    else least(100, floor(power(v_new_xp::numeric / p_level_base_xp, 1 / p_level_exponent))::int)
  end;

  update xp
     set xp = v_new_xp,
         level = v_new_level,
         updated_at = p_now_ms,
         daily_claimed_at = p_now_ms
   where guild_id = p_guild_id and user_id = p_user_id;

  insert into xp_history(guild_id, user_id, delta, reason, actor, created_at)
    values (p_guild_id, p_user_id, p_reward, 'daily', null, p_now_ms);

  return query select true, v_old_xp, v_old_level, v_new_xp, v_new_level,
    p_now_ms, p_now_ms + p_cooldown_ms;
end;
$$;
revoke all on function public.claim_daily_reward(text, text, bigint, bigint, numeric, numeric, bigint) from public;
grant execute on function public.claim_daily_reward(text, text, bigint, bigint, numeric, numeric, bigint) to service_role;

-- ============================================================
-- Whitelist (для Anti-Crash). Люди отсюда игнорируются системой.
-- ============================================================
create table if not exists whitelist (
  guild_id   text   not null,
  user_id    text   not null,
  added_by   text,
  created_at bigint not null,
  primary key (guild_id, user_id)
);

-- ============================================================
-- История наказаний (баны / муты / кики / варны-как-действие).
-- Используется !history, !checkmute, дашбордом.
-- ============================================================
create table if not exists mod_actions (
  id          bigserial primary key,
  guild_id    text   not null,
  type        text   not null,          -- ban | mute | kick | unmute | unban | warn
  target_id   text   not null,
  moderator   text   not null,
  reason      text,
  duration_ms bigint,                    -- null = перманент / не применимо
  expires_at  bigint,                    -- когда истекает (для бана/мута), null = не истекает
  active      boolean not null default true,
  created_at  bigint not null
);
create index if not exists mod_actions_idx on mod_actions (guild_id, target_id, created_at desc);
create index if not exists mod_actions_active_idx on mod_actions (guild_id, type, active);

-- ============================================================
-- Полный лог действий (для дашборда / экспорта / !history-сводок).
-- ============================================================
create table if not exists action_logs (
  id         bigserial primary key,
  guild_id   text   not null,
  type       text   not null,           -- channelDelete, roleUpdate, anticrash, ...
  actor_id   text,
  target_id  text,
  detail     jsonb  not null default '{}'::jsonb,
  created_at bigint not null
);
create index if not exists action_logs_idx on action_logs (guild_id, created_at desc);
create index if not exists action_logs_type_idx on action_logs (guild_id, type, created_at desc);

-- ============================================================
-- Резервные копии структуры сервера (snapshot каналов/ролей/категорий).
-- ============================================================
create table if not exists backups (
  id         bigserial primary key,
  guild_id   text   not null,
  kind       text   not null default 'auto',   -- auto | manual
  data       jsonb  not null,
  created_at bigint not null
);
create index if not exists backups_idx on backups (guild_id, created_at desc);

-- ============================================================
-- Sticky Roles: сохранённые роли участника (вернуть при повторном входе).
-- ============================================================
create table if not exists sticky_roles (
  guild_id  text   not null,
  user_id   text   not null,
  role_ids  jsonb  not null default '[]'::jsonb,
  saved_at  bigint not null,
  primary key (guild_id, user_id)
);

-- ============================================================
-- Кастомные команды: name -> текст ответа (на сервер).
-- ============================================================
create table if not exists custom_commands (
  guild_id   text   not null,
  name       text   not null,
  response   text   not null,
  created_by text,
  created_at bigint not null,
  primary key (guild_id, name)
);

-- ============================================================
-- Розыгрыши (giveaways) + участники.
-- ============================================================
create table if not exists giveaways (
  id             bigserial primary key,
  guild_id       text    not null,
  channel_id     text    not null,
  message_id     text,
  prize          text    not null,
  winners        int     not null default 1,
  ends_at        bigint  not null,
  requirement    text,
  required_roles jsonb   not null default '[]'::jsonb,
  excluded_roles jsonb   not null default '[]'::jsonb,
  host_id        text,
  ended          boolean not null default false,
  cancelled      boolean not null default false,
  winner_ids     jsonb   not null default '[]'::jsonb,
  pending_action text,   -- 'end' | 'cancel' | 'reroll' — запрос из дашборда, бот выполнит
  created_at     bigint  not null
);
-- если таблица создана раньше:
alter table giveaways add column if not exists pending_action text;
create index if not exists giveaways_active_idx on giveaways (ended, ends_at);
create index if not exists giveaways_msg_idx on giveaways (message_id);

create table if not exists giveaway_entries (
  giveaway_id bigint not null,
  user_id     text   not null,
  created_at  bigint not null,
  primary key (giveaway_id, user_id)
);

-- ============================================================
-- RLS: доступ идёт только через service_role с сервера (бот/дашборд),
-- который RLS обходит. Поэтому включаем RLS и НЕ создаём публичных политик —
-- так anon-ключ не сможет читать/писать эти таблицы напрямую.
-- ============================================================
alter table guild_settings enable row level security;
alter table warnings       enable row level security;
alter table tickets        enable row level security;
alter table reaction_roles enable row level security;
alter table xp             enable row level security;
alter table xp_history     enable row level security;
alter table whitelist      enable row level security;
alter table mod_actions    enable row level security;
alter table action_logs    enable row level security;
alter table backups        enable row level security;
alter table custom_commands enable row level security;
alter table sticky_roles    enable row level security;
alter table giveaways        enable row level security;
alter table giveaway_entries enable row level security;

