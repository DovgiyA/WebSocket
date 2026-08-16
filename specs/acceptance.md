# Acceptance scenarios

Mapped to integration tests and Playwright smoke.

## A1 — Rooms, events, presence, history

1. Users register/login and obtain JWTs.
2. Create a room via `POST /rooms`, then both join via WS.
3. Join acks include history and users; `user:list` broadcasts.
4. Publish `event:new`; peer receives broadcast; late joiner sees history.

## A2 — Authentication

1. REST protected routes without Authorization → `401`.
2. Invalid Bearer → `401`.
3. WS without/invalid token → rejected.
4. `POST /auth/token` is absent (`404`).
5. Register `admin` → `409`; login `admin`/`admin` succeeds with `role: admin`.

## A3 — REST history after WS publish

1. Create room, join, publish event.
2. `GET /events/:room` returns the event.

## A4 — Validation

1. Empty message → ack error.
2. Invalid room id on create/join → error.
3. Register with invalid username/password → `400`.

## A5 — Room registry

1. Create room → appears in `GET /rooms`; peers get `room:created`.
2. Sixth owned room → `409`.
3. Join non-existent room → ack error.
4. Owner deletes room → removed; `room:deleted` broadcast.
5. Admin deletes another user’s room → success.
6. Non-owner non-admin delete → `403`.
7. `GET /rooms/:id/users` returns online users.

## A6 — UI smoke (Playwright)

Register → login → create room → see in list → click shows users → join → send event.
