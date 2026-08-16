import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import Redis from 'ioredis';
import {
  RESERVED_ADMIN_USERNAME,
  UserRole,
  roleSchema,
} from '../common/schemas';
import { REDIS_CLIENT, userKey } from '../redis/redis.constants';

export type StoredUser = {
  username: string;
  passwordHash: string;
  role: UserRole;
  createdAt: string;
};

@Injectable()
export class UsersService implements OnModuleInit {
  private readonly logger = new Logger(UsersService.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async onModuleInit(): Promise<void> {
    await this.ensureAdminSeeded();
  }

  async ensureAdminSeeded(): Promise<void> {
    const existing = await this.findByUsername(RESERVED_ADMIN_USERNAME);
    if (existing) {
      return;
    }
    const passwordHash = await bcrypt.hash('admin', 10);
    await this.redis.hset(userKey(RESERVED_ADMIN_USERNAME), {
      passwordHash,
      role: 'admin',
      createdAt: new Date().toISOString(),
    });
    this.logger.log('Seeded admin user');
  }

  async findByUsername(username: string): Promise<StoredUser | null> {
    const data = await this.redis.hgetall(userKey(username));
    if (!data || !data.passwordHash || !data.role) {
      return null;
    }
    const role = roleSchema.safeParse(data.role);
    if (!role.success) {
      return null;
    }
    return {
      username,
      passwordHash: data.passwordHash,
      role: role.data,
      createdAt: data.createdAt ?? new Date(0).toISOString(),
    };
  }

  async createUser(
    username: string,
    password: string,
    role: UserRole = 'user',
  ): Promise<StoredUser> {
    const passwordHash = await bcrypt.hash(password, 10);
    const createdAt = new Date().toISOString();
    await this.redis.hset(userKey(username), {
      passwordHash,
      role,
      createdAt,
    });
    return { username, passwordHash, role, createdAt };
  }

  async verifyPassword(user: StoredUser, password: string): Promise<boolean> {
    return bcrypt.compare(password, user.passwordHash);
  }
}
