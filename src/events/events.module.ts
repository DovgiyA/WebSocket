import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { RoomsService } from '../redis/rooms.service';
import { EventsController } from './events.controller';

@Module({
  imports: [AuthModule],
  controllers: [EventsController],
  providers: [RoomsService],
  exports: [RoomsService],
})
export class EventsModule {}
