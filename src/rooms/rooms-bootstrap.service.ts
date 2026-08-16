import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { RoomsService } from '../redis/rooms.service';

@Injectable()
export class RoomsBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(RoomsBootstrapService.name);

  constructor(private readonly roomsService: RoomsService) {}

  async onModuleInit(): Promise<void> {
    const cleared = await this.roomsService.clearAllRooms();
    this.logger.log(`Room registry reset on startup (removed ${cleared})`);
  }
}
