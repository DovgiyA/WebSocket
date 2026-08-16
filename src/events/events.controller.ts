import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { limitSchema, roomSchema, zodErrorMessage } from '../common/schemas';
import { DEFAULT_EVENT_LIMIT } from '../redis/redis.constants';
import { RoomsService } from '../redis/rooms.service';

@Controller('events')
@UseGuards(JwtAuthGuard)
export class EventsController {
  constructor(private readonly roomsService: RoomsService) {}

  @Get(':room')
  async list(
    @Param('room') room: string,
    @Query('limit') limit?: string,
  ) {
    const roomParsed = roomSchema.safeParse(room);
    if (!roomParsed.success) {
      throw new BadRequestException(zodErrorMessage(roomParsed.error));
    }

    let resolvedLimit = DEFAULT_EVENT_LIMIT;
    if (limit !== undefined) {
      const limitParsed = limitSchema.safeParse(limit);
      if (!limitParsed.success) {
        throw new BadRequestException(zodErrorMessage(limitParsed.error));
      }
      resolvedLimit = limitParsed.data;
    }

    const events = await this.roomsService.listEvents(
      roomParsed.data,
      resolvedLimit,
    );
    return { room: roomParsed.data, events };
  }
}
