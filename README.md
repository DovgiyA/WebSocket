# Realtime channels (Socket.IO + NestJS + Redis)

Реактивный сервер комнат: регистрация/логин (JWT), реестр комнат, история событий в Redis, онлайн-участники, статический UI.

## Требования

- Node.js 20+
- Docker (для Redis и Testcontainers в тестах)

## Быстрый старт

```bash
cp .env.example .env
docker compose up -d
npm install
npm run build
npm run start:dev
```

Откройте UI: [http://localhost:3000](http://localhost:3000)

### Учётные данные

- Обычный пользователь: зарегистрируйтесь в UI (`Регистрация`)
- Админ (seed): `admin` / `admin` — может удалять любую комнату

## API

- `POST /auth/register` — `{ "username", "password" }`
- `POST /auth/login` — → `{ accessToken, username, role }`
- `GET/POST /rooms`, `GET /rooms/:id/users`, `DELETE /rooms/:id` (Bearer)
- `GET /events/:room` — история (Bearer)
- Socket.IO: `auth.token`, `room:join` / `leave`, `event:new`, broadcasts `room:created` / `room:deleted`

Лимит: **5 комнат на пользователя** (созданных им). Join только в комнаты из реестра.

Спеки: [`specs/`](specs/).

## Тесты

```bash
docker compose up -d
npm test                 # Jest API/WS e2e
npx playwright install chromium
npm run build
npm run test:e2e-ui      # Playwright smoke (поднимает start:prod)
```

## Скрипты

| Команда | Описание |
|---------|----------|
| `npm run start:dev` | Dev-сервер с watch |
| `npm run build` | Сборка в `dist/` |
| `npm test` | Интеграционные тесты API/WS |
| `npm run test:e2e-ui` | Playwright UI smoke |
