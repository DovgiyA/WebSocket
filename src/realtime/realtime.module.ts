import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventsModule } from '../events/events.module';
import { CleanupService } from './cleanup.service';
import { RealtimeGateway } from './realtime.gateway';
import { RoomBroadcastService } from './room-broadcast.service';

@Module({
  imports: [AuthModule, EventsModule],
  providers: [RealtimeGateway, CleanupService, RoomBroadcastService],
  exports: [RoomBroadcastService],
})
export class RealtimeModule {}
