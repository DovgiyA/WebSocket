import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard, RequestUser } from '../auth/jwt-auth.guard';
import {
  MAX_ROOMS_PER_USER,
  createRoomSchema,
  roomSchema,
  zodErrorMessage,
} from '../common/schemas';
import { RoomsService } from '../redis/rooms.service';
import { RoomBroadcastService } from '../realtime/room-broadcast.service';

@Controller('rooms')
@UseGuards(JwtAuthGuard)
export class RoomsController {
  constructor(
    private readonly roomsService: RoomsService,
    private readonly roomBroadcast: RoomBroadcastService,
  ) {}

  @Get()
  async list() {
    const rooms = await this.roomsService.listRooms();
    return { rooms };
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Req() req: { user: RequestUser }, @Body() body: unknown) {
    const parsed = createRoomSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(zodErrorMessage(parsed.error));
    }
    const { id } = parsed.data;
    if (await this.roomsService.roomExists(id)) {
      throw new ConflictException('Room already exists');
    }
    const owned = await this.roomsService.countOwnedRooms(req.user.username);
    if (owned >= MAX_ROOMS_PER_USER) {
      throw new ConflictException(`Room limit reached (${MAX_ROOMS_PER_USER})`);
    }
    const room = await this.roomsService.createRoom(id, req.user.username);
    this.roomBroadcast.emitCreated(room);
    return room;
  }

  @Get(':id/users')
  async users(@Param('id') id: string) {
    const parsed = roomSchema.safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException(zodErrorMessage(parsed.error));
    }
    if (!(await this.roomsService.roomExists(parsed.data))) {
      throw new NotFoundException('Room not found');
    }
    const users = await this.roomsService.listUsers(parsed.data);
    return { room: parsed.data, users };
  }

  @Delete(':id')
  async remove(@Req() req: { user: RequestUser }, @Param('id') id: string) {
    const parsed = roomSchema.safeParse(id);
    if (!parsed.success) {
      throw new BadRequestException(zodErrorMessage(parsed.error));
    }
    const meta = await this.roomsService.getRoomMeta(parsed.data);
    if (!meta) {
      throw new NotFoundException('Room not found');
    }
    const isOwner = meta.createdBy === req.user.username;
    const isAdmin = req.user.role === 'admin';
    if (!isOwner && !isAdmin) {
      throw new ForbiddenException('Only owner or admin can delete this room');
    }

    await this.roomBroadcast.kickFromRoom(parsed.data);
    await this.roomsService.deleteRoom(parsed.data);
    this.roomBroadcast.emitDeleted(parsed.data);
    return { id: parsed.data };
  }
}
