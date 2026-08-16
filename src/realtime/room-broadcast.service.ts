import { Injectable } from '@nestjs/common';
import { Server } from 'socket.io';
import { RoomSummary } from '../common/schemas';

@Injectable()
export class RoomBroadcastService {
  private server?: Server;

  setServer(server: Server): void {
    this.server = server;
  }

  emitCreated(room: RoomSummary): void {
    this.server?.emit('room:created', room);
  }

  emitDeleted(id: string): void {
    this.server?.emit('room:deleted', { id });
  }

  async kickFromRoom(room: string): Promise<void> {
    if (!this.server) {
      return;
    }
    const sockets = await this.server.in(room).fetchSockets();
    for (const socket of sockets) {
      socket.data.room = undefined;
      await socket.leave(room);
    }
  }
}
