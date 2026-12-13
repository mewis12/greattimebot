# Запуск GreatTime Bot 24/7

Боту нужен **постоянно включённый** хост (у него живой WebSocket к Discord и
фоновые задачи) — на «серверлес» вроде Vercel он работать не будет. Дашборд —
обычный Express, поэтому и бот, и панель удобно держать на одном хосте: команда
`npm start` поднимает оба процесса сразу (через `concurrently`), а дашборд слушает
порт из переменной `PORT`, который выдаёт платформа.

Ниже два пути:
- **A. Railway** — проще всего, «залил репозиторий → работает» (похоже на то, что ты хотел от Vercel).
- **B. VPS + PM2** (Oracle Cloud Always Free и т.п.) — полностью бесплатно и без засыпаний.

---

## A. Railway (бот + дашборд в одном сервисе)

1. Залей проект на **GitHub** (файл `.env` НЕ коммить — он уже в `.gitignore`).
2. https://railway.app → **New Project → Deploy from GitHub repo** → выбери репозиторий.
   Railway сам поставит зависимости и запустит `npm start` (поднимутся и бот, и дашборд).
3. **Variables** → добавь переменные из `.env.example`:
   `DISCORD_TOKEN`, `CLIENT_ID`, `CLIENT_SECRET`, `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`,
   `SESSION_SECRET` (случайная строка длиной не менее 32 байт), `OWNER_DISCORD_ID=1150004638943293522`.
   `PORT` задавать не нужно — Railway даёт свой. `OWNER_DISCORD_ID` — единственный Discord ID,
   которому разрешён вход, даже если другие пользователи являются владельцами или администраторами серверов.
4. **Settings → Networking → Generate Domain** — получишь адрес вида `https://xxx.up.railway.app`.
   Добавь ещё две переменные:
   ```
   DASHBOARD_URL=https://xxx.up.railway.app
   OAUTH_REDIRECT_URI=https://xxx.up.railway.app/auth/callback
   ```
5. Discord Developer Portal → **OAuth2 → Redirects** → добавь тот же
   `https://xxx.up.railway.app/auth/callback`.
6. Один раз зарегистрируй slash-команды. Проще всего — локально со своего ПК:
   ```bash
   npm run deploy
   ```
   (нужны только `DISCORD_TOKEN` и `CLIENT_ID` в локальном `.env`.) Либо запусти
   `npm run deploy` как разовую команду в Railway.
7. Discord Developer Portal → **Bot** → включи *Server Members Intent* и *Message Content Intent*.

Готово: бот онлайн 24/7, дашборд — по выданному адресу. Обновление — просто `git push`,
Railway пере-деплоит сам (`npm run deploy` повторяй только если менялись команды).

> ⚠️ Про бесплатные тарифы: у Railway пробный кредит ограничен; у **Render free**
> веб-сервисы «засыпают» при простое — для бота это значит уход в оффлайн, поэтому
> либо платный план, либо путь **B (VPS)** ниже — он бесплатный и без засыпаний.

---

## B. VPS + PM2 (Oracle Cloud Always Free / любой Ubuntu)

Полностью бесплатный вариант на Oracle Cloud Always Free. Те же шаги подойдут для любого
Ubuntu-VPS. Дашборд можно держать локально и запускать по надобности — 24/7
обязателен только бот.

## 1. Создать бесплатный сервер (Oracle Cloud Always Free)

1. Зарегистрируйся на https://www.oracle.com/cloud/free/ (нужна карта только
   для верификации, с «Always Free» ресурсов деньги не списывают).
2. Создай инстанс: Compute → Instances → Create Instance.
   - Image: **Ubuntu 22.04**.
   - Shape: **Ampere (ARM), Always Free eligible** (например VM.Standard.A1.Flex, 1 OCPU / 6 ГБ — с запасом).
3. Скачай приватный SSH-ключ при создании.
4. В разделе Networking открой доступ только к **80/443** для reverse proxy.
   Порт **3000 не публикуй**: Dashboard слушает `127.0.0.1:3000`, а наружу
   должен выходить только HTTPS через nginx или Caddy.

## 2. Подключиться и поставить окружение

```bash
ssh -i твой_ключ.key ubuntu@ПУБЛИЧНЫЙ_IP

# Node.js 22 (версия проекта указана в package.json)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs git

# pm2 — менеджер процессов (держит бота онлайн)
sudo npm install -g pm2
```

## 3. Залить код

Вариант А (через git — рекомендую):
```bash
git clone ТВОЙ_РЕПОЗИТОРИЙ greattime-bot
cd greattime-bot
```
Вариант Б: закинь папку проекта через scp/SFTP на сервер.

> Важно: файл `.env` НЕ коммить в git. Его создаём прямо на сервере (шаг 4).

```bash
npm install
```

## 4. Создать .env на сервере

```bash
nano .env
```
Вставь свои значения (см. `.env.example`). Обязательно задай `OWNER_DISCORD_ID=1150004638943293522`
и длинный случайный `SESSION_SECRET`. В продакшене дашборд должен работать за HTTPS-прокси.
Для продакшена укажи публичный адрес HTTPS-прокси (например, домен с Caddy или nginx):
```
DASHBOARD_URL=https://ПАНЕЛЬ.ТВОЙ-ДОМЕН
OAUTH_REDIRECT_URI=https://ПАНЕЛЬ.ТВОЙ-ДОМЕН/auth/callback
```
И в Discord Developer Portal → OAuth2 → Redirects добавь этот же
`https://ПАНЕЛЬ.ТВОЙ-ДОМЕН/auth/callback`. Прокси должен передавать заголовок
`X-Forwarded-Proto: https`, чтобы защищённая сессия работала корректно.

Прокси должен передавать `X-Forwarded-Proto: https` и проксировать только на
`http://127.0.0.1:3000`. Не запускай одновременно nginx и Caddy на одном из
портов 80/443 — второй процесс завершится с ошибкой `address already in use`.
После изменения `.env` выставь права `chmod 600 .env` и перезапусти Dashboard.

## Безопасность веб-панели

Вход выполняется через Discord OAuth2 с проверкой одноразового `state`. После входа
сессия пересоздаётся, cookie имеет `HttpOnly`, `SameSite=Lax` и в production `Secure`.
Сессии хранятся в ограниченном TTL-store процесса; при нескольких экземплярах
панели используй общий Redis-store, иначе после перезапуска потребуется войти снова.
Все страницы панели и маршруты управления требуют точного совпадения ID с
`OWNER_DISCORD_ID`. Права владельца или администратора Discord-сервера сами по себе
доступ не дают. POST-маршруты защищены CSRF-токеном. После изменения OAuth redirect URI
в Discord Developer Portal обнови `OAUTH_REDIRECT_URI` и перезапусти приложение.

Перед деплоем запусти `npm test` и `npm audit --omit=dev`.

Ссылка приглашения бота больше не использует `Administrator`: права ограничены
функциями GreatTime (сообщения, реакции, модерация, каналы/роли, вебхуки и аудит).
Если какие-то модули не работают, подними роль бота выше управляемых ролей и выдай
только недостающий флаг вручную — не включай Administrator.

## Панель Midnight

После входа откроется обзор первого сервера, на котором присутствует бот.
Через переключатель в боковом меню можно выбрать другой доступный сервер.
Страница «Управление» содержит все прежние настройки и формы модулей,
а центр Anti-Crash — правила, реакцию, лимиты и доверенные роли.
Сохранение использует те же маршруты и таблицы базы данных.

Обзор показывает приблизительное число участников из Discord и статистику
по существующим таблицам `action_logs` и `tickets` за 7, 14 или 30 дней.
Если источник недоступен, вместо числа выводится «—». При объёме более
1 000 записей за 30 дней график помечается как неполный.

## Daily Rewards

В разделе «XP и уровни» панели Midnight можно включить ежедневные награды,
задать минимальный/максимальный диапазон XP и интервал в часах. По умолчанию
команда `!daily` включена, выдаёт от 500 до 1500 XP раз в 24 часа. Таймер
хранится в таблице `xp`, переживает перезапуск и защищён блокировкой строки
Postgres от параллельных вызовов. Настройки применяются без перезапуска бота.

Если база уже использовалась, повторно выполни `schema.sql` в Supabase SQL Editor.
Миграция добавляет `xp.daily_claimed_at` и функцию `claim_daily_reward` безопасно,
без удаления накопленного XP. Без этой миграции команда не начисляет награду.

## 5. Зарегистрировать команды (один раз)

```bash
npm run deploy
```

## 6. Запустить 24/7 через pm2

Только бот (минимум для 24/7):
```bash
pm2 start ecosystem.config.js --only greattime-bot
```
Бот + дашборд:
```bash
pm2 start ecosystem.config.js
```

Сохранить список процессов и включить автозапуск после перезагрузки сервера:
```bash
pm2 save
pm2 startup    # выполни команду, которую он подскажет (sudo ...)
```

## Полезные команды pm2

```bash
pm2 list             # что запущено
pm2 logs             # живые логи (Ctrl+C — выйти)
pm2 logs greattime-bot
pm2 restart greattime-bot
pm2 stop greattime-bot
```

## Обновление кода

```bash
cd greattime-bot
git pull
npm install
npm run deploy       # только если менялись/добавлялись команды
pm2 restart all
```

## Частые проблемы

- **Used disallowed intents** — включи в Discord Developer Portal → Bot →
  Server Members Intent и Message Content Intent.
- **Бот онлайн, но не отвечает на команды** — прогони `npm run deploy` и подожди
  (глобальные команды обновляются до ~1 часа; для мгновенного обновления укажи
  `GUILD_ID` в .env).
- **Дашборд не открывается снаружи** — проверь, что nginx/Caddy слушает 80/443,
  проксирует на `127.0.0.1:3000`, передаёт `X-Forwarded-Proto: https`, а процесс
  `greattime-dashboard` запущен (`pm2 list`). Порт 3000 снаружи открывать нельзя.
- **Ошибка `address already in use` у Caddy** — порт 80/443 уже занят nginx.
  Оставь один reverse proxy и проверь `ss -ltnp | grep -E ':80|:443|:3000'`.
- **Dashboard завершается при старте** — проверь `SESSION_SECRET` (не менее 32
  символов), `DISCORD_TOKEN`, OAuth-переменные и HTTPS redirect URI.
