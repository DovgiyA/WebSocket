import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Inject, Logger } from '@nestjs/common';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { randomUUID } from 'crypto';
import { Server, Socket } from 'socket.io';
import { AuthService } from '../auth/auth.service';
import {
  Ack,
  RoomEvent,
  UserRole,
  eventListSchema,
  eventNewSchema,
  fail,
  ok,
  roomJoinSchema,
  roomLeaveSchema,
  userListSchema,
  zodErrorMessage,
} from '../common/schemas';
import { DEFAULT_EVENT_LIMIT, REDIS_CLIENT, REDIS_SUB_CLIENT } from '../redis/redis.constants';
import { RoomsService } from '../redis/rooms.service';
import { RoomBroadcastService } from './room-broadcast.service';

type AuthedSocket = Socket & {
  data: {
    username?: string;
    role?: UserRole;
    room?: string;
  };
};

@WebSocketGateway({
  cors: { origin: true, credentials: true },
})
export class RealtimeGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(RealtimeGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly authService: AuthService,
    private readonly roomsService: RoomsService,
    private readonly roomBroadcast: RoomBroadcastService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_SUB_CLIENT) private readonly redisSub: Redis,
  ) {}

  afterInit(server: Server): void {
    server.adapter(createAdapter(this.redis, this.redisSub) as never);
    this.roomBroadcast.setServer(server);
    server.use(async (socket: AuthedSocket, next) => {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) {
        this.logger.warn(`auth failed: missing token socket=${socket.id}`);
        next(new Error('Unauthorized'));
        return;
      }
      try {
        const payload = await this.authService.verifyToken(token);
        socket.data.username = payload.username;
        socket.data.role = payload.role;
        next();
      } catch {
        this.logger.warn(`auth failed: invalid token socket=${socket.id}`);
        next(new Error('Unauthorized'));
      }
    });
    this.logger.log('Socket.IO Redis adapter attached');
  }

  async handleConnection(client: AuthedSocket): Promise<void> {
    this.logger.log(
      `connection username=${client.data.username ?? 'unknown'} role=${client.data.role ?? 'unknown'} socket=${client.id}`,
    );
  }

  async handleDisconnect(client: AuthedSocket): Promise<void> {
    const username = client.data.username;
    const room = client.data.room;
    this.logger.log(
      `disconnect username=${username ?? 'unknown'} socket=${client.id}`,
    );
    if (!username || !room) {
      return;
    }
    try {
      const users = await this.roomsService.removePresence(room, username, client.id);
      this.server.to(room).emit('user:list', { room, users });
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
    }
  }

  @SubscribeMessage('room:join')
  async onRoomJoin(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<{ room: string; events: RoomEvent[]; users: string[] }>> {
    const username = client.data.username;
    if (!username) {
      return fail('Unauthorized');
    }

    const parsed = roomJoinSchema.safeParse(body);
    if (!parsed.success) {
      return fail(zodErrorMessage(parsed.error));
    }
    const { room } = parsed.data;

    try {
      if (!(await this.roomsService.roomExists(room))) {
        return fail('Room does not exist');
      }

      if (client.data.room && client.data.room !== room) {
        await this.leaveRoom(client, client.data.room);
      }

      await client.join(room);
      client.data.room = room;
      const users = await this.roomsService.addPresence(room, username, client.id);
      const events = await this.roomsService.listEvents(room, DEFAULT_EVENT_LIMIT);

      this.server.to(room).emit('user:list', { room, users });
      this.logger.log(`room:join room=${room} username=${username} socket=${client.id}`);

      return ok({ room, events, users });
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
      return fail('Failed to join room');
    }
  }

  @SubscribeMessage('room:leave')
  async onRoomLeave(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<{ room: string }>> {
    const username = client.data.username;
    if (!username) {
      return fail('Unauthorized');
    }

    const parsed = roomLeaveSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return fail(zodErrorMessage(parsed.error));
    }

    const room = parsed.data.room ?? client.data.room;
    if (!room) {
      return fail('Not in a room');
    }

    try {
      await this.leaveRoom(client, room);
      this.logger.log(`room:leave room=${room} username=${username} socket=${client.id}`);
      return ok({ room });
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
      return fail('Failed to leave room');
    }
  }

  @SubscribeMessage('event:new')
  async onEventNew(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<RoomEvent>> {
    const username = client.data.username;
    if (!username) {
      return fail('Unauthorized');
    }

    const parsed = eventNewSchema.safeParse(body);
    if (!parsed.success) {
      return fail(zodErrorMessage(parsed.error));
    }

    const { room, kind, message } = parsed.data;
    if (client.data.room !== room) {
      return fail('Join the room before publishing events');
    }

    const event: RoomEvent = {
      id: randomUUID(),
      room,
      author: username,
      kind,
      message,
      timestamp: new Date().toISOString(),
    };

    try {
      await this.roomsService.addEvent(event);
      this.server.to(room).emit('event:new', event);
      this.logger.log(
        `event:new id=${event.id} room=${room} author=${username} kind=${kind}`,
      );
      return ok(event);
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
      return fail('Failed to publish event');
    }
  }

  @SubscribeMessage('event:list')
  async onEventList(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<{ room: string; events: RoomEvent[] }>> {
    if (!client.data.username) {
      return fail('Unauthorized');
    }

    const parsed = eventListSchema.safeParse(body);
    if (!parsed.success) {
      return fail(zodErrorMessage(parsed.error));
    }

    try {
      const events = await this.roomsService.listEvents(
        parsed.data.room,
        parsed.data.limit ?? DEFAULT_EVENT_LIMIT,
      );
      return ok({ room: parsed.data.room, events });
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
      return fail('Failed to list events');
    }
  }

  @SubscribeMessage('user:list')
  async onUserList(
    @ConnectedSocket() client: AuthedSocket,
    @MessageBody() body: unknown,
  ): Promise<Ack<{ room: string; users: string[] }>> {
    if (!client.data.username) {
      return fail('Unauthorized');
    }

    const parsed = userListSchema.safeParse(body);
    if (!parsed.success) {
      return fail(zodErrorMessage(parsed.error));
    }

    try {
      const users = await this.roomsService.listUsers(parsed.data.room);
      return ok({ room: parsed.data.room, users });
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
      return fail('Failed to list users');
    }
  }

  private async leaveRoom(client: AuthedSocket, room: string): Promise<void> {
    const username = client.data.username;
    if (!username) {
      return;
    }
    await client.leave(room);
    if (client.data.room === room) {
      client.data.room = undefined;
    }
    const users = await this.roomsService.removePresence(room, username, client.id);
    this.server.to(room).emit('user:list', { room, users });
  }
}
