import { Global, Inject, Logger, Module, OnModuleDestroy } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { REDIS_CLIENT, REDIS_SUB_CLIENT } from './redis.constants';

@Global()
@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.getOrThrow<string>('REDIS_URL');
        const client = new Redis(url, { maxRetriesPerRequest: null });
        client.on('error', (err) => {
          Logger.error(err.message, err.stack, 'RedisClient');
        });
        return client;
      },
    },
    {
      provide: REDIS_SUB_CLIENT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.getOrThrow<string>('REDIS_URL');
        const client = new Redis(url, { maxRetriesPerRequest: null });
        client.on('error', (err) => {
          Logger.error(err.message, err.stack, 'RedisSubClient');
        });
        return client;
      },
    },
  ],
  exports: [REDIS_CLIENT, REDIS_SUB_CLIENT],
})
export class RedisModule implements OnModuleDestroy {
  private readonly logger = new Logger(RedisModule.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_SUB_CLIENT) private readonly redisSub: Redis,
  ) {}

  async onModuleDestroy(): Promise<void> {
    try {
      this.redis.disconnect();
      this.redisSub.disconnect();
    } catch (err) {
      this.logger.error(
        err instanceof Error ? err.message : String(err),
        err instanceof Error ? err.stack : undefined,
      );
    }
  }
}
