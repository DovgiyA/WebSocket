import { Inject, Injectable, Logger } from '@nestjs/common';
import Redis from 'ioredis';
import {
  RoomEvent,
  RoomMeta,
  RoomSummary,
  roomEventSchema,
  roomMetaSchema,
  roomSchema,
  zodErrorMessage,
} from '../common/schemas';
import {
  DEFAULT_EVENT_LIMIT,
  HISTORY_MAX_LENGTH,
  HISTORY_TTL_SECONDS,
  REDIS_CLIENT,
  eventsKey,
  ownedRoomsKey,
  roomMetaKey,
  roomsSetKey,
  socketsKey,
  usersKey,
} from './redis.constants';

@Injectable()
export class RoomsService {
  private readonly logger = new Logger(RoomsService.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async clearAllRooms(): Promise<number> {
    const ids = await this.redis.smembers(roomsSetKey());
    for (const id of ids) {
      await this.deleteRoom(id);
    }
    await this.redis.del(roomsSetKey());

    let cursor = '0';
    do {
      const [next, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        'user:*:rooms',
        'COUNT',
        100,
      );
      cursor = next;
      if (keys.length > 0) {
        await this.redis.del(...keys);
      }
    } while (cursor !== '0');

    this.logger.log(`Startup: cleared ${ids.length} rooms from registry`);
    return ids.length;
  }

  async roomExists(room: string): Promise<boolean> {
    return (await this.redis.sismember(roomsSetKey(), room)) === 1;
  }

  async getRoomMeta(room: string): Promise<RoomMeta | null> {
    const raw = await this.redis.get(roomMetaKey(room));
    if (!raw) {
      return null;
    }
    try {
      const parsed = roomMetaSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async countOwnedRooms(username: string): Promise<number> {
    return this.redis.scard(ownedRoomsKey(username));
  }

  async createRoom(id: string, createdBy: string): Promise<RoomSummary> {
    const meta: RoomMeta = {
      id,
      createdBy,
      createdAt: new Date().toISOString(),
    };
    const pipeline = this.redis.pipeline();
    pipeline.sadd(roomsSetKey(), id);
    pipeline.set(roomMetaKey(id), JSON.stringify(meta));
    pipeline.sadd(ownedRoomsKey(createdBy), id);
    await pipeline.exec();
    return { ...meta, onlineCount: 0 };
  }

  async listRooms(): Promise<RoomSummary[]> {
    const ids = await this.redis.smembers(roomsSetKey());
    const rooms: RoomSummary[] = [];
    for (const id of ids.sort()) {
      const meta = await this.getRoomMeta(id);
      if (!meta) {
        continue;
      }
      const onlineCount = await this.redis.scard(usersKey(id));
      rooms.push({ ...meta, onlineCount });
    }
    return rooms;
  }

  async deleteRoom(room: string): Promise<RoomMeta | null> {
    const meta = await this.getRoomMeta(room);
    if (!meta) {
      return null;
    }

    const onlineUsers = await this.redis.smembers(usersKey(room));
    const pipeline = this.redis.pipeline();
    pipeline.srem(roomsSetKey(), room);
    pipeline.del(roomMetaKey(room));
    pipeline.srem(ownedRoomsKey(meta.createdBy), room);
    pipeline.del(eventsKey(room));
    pipeline.del(usersKey(room));
    for (const username of onlineUsers) {
      pipeline.del(socketsKey(room, username));
    }
    await pipeline.exec();
    return meta;
  }

  async addEvent(event: RoomEvent): Promise<void> {
    const key = eventsKey(event.room);
    const pipeline = this.redis.pipeline();
    pipeline.lpush(key, JSON.stringify(event));
    pipeline.ltrim(key, 0, HISTORY_MAX_LENGTH - 1);
    pipeline.expire(key, HISTORY_TTL_SECONDS);
    await pipeline.exec();
  }

  async listEvents(
    room: string,
    limit: number = DEFAULT_EVENT_LIMIT,
  ): Promise<RoomEvent[]> {
    const parsedRoom = roomSchema.safeParse(room);
    if (!parsedRoom.success) {
      throw new Error(zodErrorMessage(parsedRoom.error));
    }
    const capped = Math.min(Math.max(limit, 1), HISTORY_MAX_LENGTH);
    const raw = await this.redis.lrange(eventsKey(parsedRoom.data), 0, capped - 1);
    const events: RoomEvent[] = [];
    for (const item of raw) {
      try {
        const parsed = roomEventSchema.safeParse(JSON.parse(item));
        if (parsed.success) {
          events.push(parsed.data);
        }
      } catch (err) {
        this.logger.error(
          `Failed to parse stored event: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    return events;
  }

  async addPresence(room: string, username: string, socketId: string): Promise<string[]> {
    const pipeline = this.redis.pipeline();
    pipeline.sadd(socketsKey(room, username), socketId);
    pipeline.sadd(usersKey(room), username);
    await pipeline.exec();
    return this.listUsers(room);
  }

  async removePresence(
    room: string,
    username: string,
    socketId: string,
  ): Promise<string[]> {
    const sockKey = socketsKey(room, username);
    await this.redis.srem(sockKey, socketId);
    const remaining = await this.redis.scard(sockKey);
    if (remaining === 0) {
      await this.redis.del(sockKey);
      await this.redis.srem(usersKey(room), username);
    }
    return this.listUsers(room);
  }

  async listUsers(room: string): Promise<string[]> {
    const users = await this.redis.smembers(usersKey(room));
    return users.sort();
  }

  async clearExpiredHistory(): Promise<number> {
    let cursor = '0';
    let cleared = 0;
    do {
      const [next, keys] = await this.redis.scan(
        cursor,
        'MATCH',
        'room:*:events',
        'COUNT',
        100,
      );
      cursor = next;
      for (const key of keys) {
        const ttl = await this.redis.ttl(key);
        if (ttl === -1) {
          await this.redis.expire(key, HISTORY_TTL_SECONDS);
        } else if (ttl === -2) {
          cleared += 1;
        } else if (ttl === 0) {
          await this.redis.del(key);
          cleared += 1;
        }
      }
    } while (cursor !== '0');
    return cleared;
  }
}
