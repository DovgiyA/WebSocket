import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { RoomsService } from '../redis/rooms.service';

@Injectable()
export class CleanupService {
  private readonly logger = new Logger(CleanupService.name);

  constructor(private readonly roomsService: RoomsService) {}

  @Cron(CronExpression.EVERY_10_MINUTES)
  async clearHistory(): Promise<void> {
    try {
      const cleared = await this.roomsService.clearExpiredHistory();
      this.logger.log(`cleared rooms: ${cleared}`);
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
    }
  }
}
