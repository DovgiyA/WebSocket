# Socket.IO event contract

Namespace: `/` (default). Transport: Socket.IO over the NestJS HTTP server.

## Authentication

- Client connects with `auth: { token: '<JWT>' }` (`socket.handshake.auth.token`).
- JWT is issued by `POST /auth/login` and includes `username` and `role`.
- Server verifies JWT on handshake. Invalid/missing token → connection rejected.
- `author` for events is taken **only** from JWT `username` claim.

## Ack envelope

```ts
type AckOk<T> = { ok: true; data: T };
type AckErr = { ok: false; error: string };
type Ack<T> = AckOk<T> | AckErr;
```

## Zod field rules

| Field | Rule |
|-------|------|
| `username` | `^[a-zA-Z0-9_-]{2,24}$` |
| `password` | length 6–72 |
| `room` / room `id` | `^[a-zA-Z0-9_-]{1,32}$` |
| `kind` | `message` \| `task` \| `notification` |
| `message` | length 1–500 |
| `N` / `limit` | 1–100, default 50 |

## Client → Server

### `room:join`

Payload: `{ room: string }`

Ack `data`: `{ room: string; events: RoomEvent[]; users: string[] }`

Side effects:

- Room MUST exist in the registry; otherwise ack error.
- Leave previous room if any (one active room per socket).
- Add socket to Socket.IO room and Redis presence.
- Broadcast `user:list` to the room.

### `room:leave`

Payload: `{ room?: string }`

Ack `data`: `{ room: string }`

### `event:new`

Payload: `{ room: string; kind: Kind; message: string }` — **no** `author`

Ack `data`: full `RoomEvent`

### `event:list` / `user:list`

Unchanged (ack with room-scoped data).

## Server → Client (broadcasts)

### `event:new`

Full `RoomEvent` after a successful publish.

### `user:list`

`{ room: string; users: string[] }` after join/leave/disconnect.

### `room:created`

`{ id, createdBy, createdAt, onlineCount }` — fan-out to all authenticated sockets.

### `room:deleted`

`{ id: string }` — fan-out to all authenticated sockets; clients in that room should leave UI state.

## RoomEvent

```ts
{
  id: string;
  room: string;
  author: string;
  kind: 'message' | 'task' | 'notification';
  message: string;
  timestamp: string;
}
```
