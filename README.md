# CXRNER ARENA

Telegram Mini App, Telegram Bot webhook, пульт ведущего для iPhone и сцена для OBS (`1920×1080`) независимого музыкального лейбла **CXRNER MUSIC** (Бишкек). Хостинг приложения, API, медиа-прокси, D1, приватного R2 и SQLite-backed Durable Objects — **Cloudflare Workers**.

- Язык интерфейса: **русский**
- Хранение времени: **UTC** (ISO-8601)
- Отображение времени событий: **`Asia/Bishkek`**
- Контракт внешнего пульта: [docs/LIVE-STUDIO-CONTRACT.md](./docs/LIVE-STUDIO-CONTRACT.md) (подключён тестовый адаптер; реальный API LIVE STUDIO требует проверки на живом сервисе)

---

## Быстрый старт (локально)

Требуется Node.js 22+ и npm.

```bash
# 1. Установка зависимостей
npm install

# 2. Локальные переменные окружения (файл .dev.vars игнорируется git)
cp .dev.vars.example .dev.vars

# 3. Применение миграций в локальную D1
npm run db:migrate:local

# 4. Запуск dev-сервера (Vite + @cloudflare/vite-plugin, реальные локальные D1/R2/DO)
npm run dev
```

После запуска сервера заполните локальную базу тестовым турниром (8 вымышленных артистов, 3 судьи `kazumaiq` / `Rxynor` / `Narvent`, синтезированные чистые WAV-превью, SVG-обложки, Blind Listening, King of the Arena, Producer Challenge и каталог CXRNER DROP):

```bash
npm run seed:local
# или: curl -X POST http://localhost:5173/api/dev/seed
```

> В production (`APP_ENV=production` и `DEV_IMPERSONATION_ENABLED=false`) эндпоинты `/api/dev/seed`, `/api/dev/roles` и `/api/auth/dev-switch` полностью отключены и возвращают `403`.

---

## Адреса маршрутов

| Экран | Путь | Описание |
| --- | --- | --- |
| Mini App (главная) | `/` | Лента, фильтры «Сейчас / Скоро / Итоги», баннер и быстрые переходы |
| Баттлы и режимы | `/battles` | Турнир, Blind Listening, King of the Arena, Producer Challenge |
| Слепой A/B-плеер | `/match/:matchId` | Прямой вход по QR (на десктопе — сетка рядом) |
| Сетка турнира | `/bracket/:eventId` | Этапы, пары (строго обезличены до раскрытия), Golden Save |
| Заявки артиста | `/submit`, `/my-submissions` | Черновик, обрезка и очистка WAV в браузере, прогресс, история |
| Панель жюри | `/judge` | Только для привязанных Telegram ID (`kazumaiq`, `Rxynor`, `Narvent`) |
| Пульт ведущего | `/host` | 5 вкладок для iPhone, превью 16:9, QR, репетиция |
| Сцена OBS (16:9) | `/stage/:eventId` | 1920×1080 без навигации и прав управления; `?rehearsal=1` для репетиции |
| King of the Arena | `/king` | Трон чемпиона, число защит, очередь вызовов, история |
| Producer Challenge | `/challenge` | Тема недели, сроки, приз, отправка трека |
| Рейтинг и сеть | `/ranking` | Победы, XP (отдельно), ранги `Rookie → Legend`, коллабы |
| CXRNER DROP | `/drop` | Внутренние CX Coins, журнал, каталог, идемпотентные запросы |
| Профиль | `/profile` | Статистика, XP, значки, избранное, настройки, «Меньше эффектов» |

---

## Режим репетиции

1. Откройте `/host` с ролью ведущего (в локальном dev переключитесь через `/profile → DEV`).
2. Нажмите **«Репетиция»** — появится жёлтая рамка `РЕПЕТИЦИЯ · Изолированные данные`.
3. Комната репетиции использует отдельный Durable Object (`rehearsal:<eventId>`).
4. Можно переключать все 6 сцен OBS (`/stage/evt_demo_2027?rehearsal=1`), добавлять **+Тест-голоса**, проверять раскрытие и нажимать **«Сбросить репетицию»**.
5. Боевая D1, XP, CX Coins и Telegram-уведомления при репетиции **не изменяются**.

---

## Проверки и сборка

```bash
npm run cf-typegen     # Генерация worker-configuration.d.ts из wrangler.jsonc
npm run typecheck      # Строгий TypeScript (app + worker)
npm run lint           # ESLint
npm test               # Unit-тесты (crypto, initData HMAC, clean WAV, ранги)
npm run build          # Production-сборка (dist/client + worker bundle)
npx wrangler deploy --dry-run
```

---

## Деплой на Cloudflare

> Деплой выполняется **только** в явно выбранный аккаунт и окружение. Не затрагивайте действующего бота и другие проекты лейбла.

```bash
# 1. Создать D1 и вставить database_id в wrangler.jsonc
npx wrangler d1 create cxrner-arena-db

# 2. Создать приватный R2 бакет (НЕ включайте публичный доступ)
npx wrangler r2 bucket create cxrner-arena-media

# 3. Применить миграции к production D1
npm run db:migrate:remote

# 4. Задать секреты (значения не хранятся в репозитории)
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
npx wrangler secret put SESSION_SECRET
npx wrangler secret put TRUSTED_JUDGE_IDS       # через запятую Telegram ID судей
npx wrangler secret put HOST_TELEGRAM_IDS       # через запятую Telegram ID ведущих
npx wrangler secret put CHANNEL_CHAT_ID         # опционально для постов в канал

# 5. В wrangler.jsonc / env задать APP_ENV="production", DEV_IMPERSONATION_ENABLED="false", PUBLIC_BASE_URL="https://<ваш-домен>"
# 6. Задеплоить
npx wrangler deploy
```

### Настройка BotFather и Webhook

1. В `@BotFather` создайте отдельного бота для CXRNER ARENA и получите `TELEGRAM_BOT_TOKEN`.
2. Укажите URL Mini App (`https://<ваш-домен>/`) через `/setmenubutton` или Mini App настройки.
3. Зарегистрируйте HTTPS webhook с тем же `TELEGRAM_WEBHOOK_SECRET`:

```bash
curl -X POST "https://api.telegram.org/bot<TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://<ваш-домен>/telegram/webhook",
    "secret_token": "<TELEGRAM_WEBHOOK_SECRET>"
  }'
```

Команды бота: `/start` (обложка + актуальное событие + кнопки «Открыть арену», «Подать демо», «Мои заявки»), `/help`, `/settings`.

---

## Ограничения проверки прослушивания

- Сервер (`LiveRoomDO`) принимает пинги воспроизведения и ограничивает засчитанные миллисекунды реальной разницей серверного времени (`Date.now() - last_ping_ms`).
- Клиент не отправляет пинги во время паузы, перемотки и буферизации.
- **Честное ограничение**: ни одно веб-приложение не может доказать, что пользователь физически держит телефон у уха и не выключил звук на уровне системы. Механизм надёжно защищает от мгновенного накручивания без проигрывания фрагмента, но не от беззвучного воспроизведения в реальном времени.

---

## Возможные платные ресурсы Cloudflare

- **Workers Paid plan** (от \$5/мес) рекомендуется для live-эфиров с большим числом зрителей (увеличенные лимиты CPU, D1 и Durable Objects SQLite).
- **Durable Objects** тарифицируются по запросам и длительности; используется WebSocket Hibernation (`acceptWebSocket`), чтобы минимизировать расходы во время простоев.
- **R2**: 10 ГБ хранения и нулевая плата за исходящий трафик (egress); следите за политикой удаления отклонённых исходников (`REJECTED_RETENTION_DAYS=30`).
- **D1**: бесплатный уровень покрывает локальную разработку и малые трансляции; для крупных сезонов проверьте актуальные лимиты чтения/записи Cloudflare.

---

## Структура ассетов

- `assets-src/cxrner-mark.svg` — исходник заменяемого знака `CXRNER / ARENA`.
- `assets-src/split-vinyl.svg` — исходник расколотой пластинки A (ультрафиолет) / B (ледяной голубой).
- `assets-src/bot-cover.svg` — заставка для `/start` бота.
- Референсные изображения из задания **не входят** в репозиторий, `public/` и сборку.