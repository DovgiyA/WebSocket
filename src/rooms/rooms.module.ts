import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { EventsModule } from '../events/events.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { RoomsBootstrapService } from './rooms-bootstrap.service';
import { RoomsController } from './rooms.controller';

@Module({
  imports: [AuthModule, EventsModule, RealtimeModule],
  controllers: [RoomsController],
  providers: [RoomsBootstrapService],
})
export class RoomsModule {}
