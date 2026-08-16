import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  RESERVED_ADMIN_USERNAME,
  UserRole,
} from '../common/schemas';
import { UsersService } from './users.service';

export type JwtPayload = {
  username: string;
  sub: string;
  role: UserRole;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
  ) {}

  async register(
    username: string,
    password: string,
  ): Promise<{ username: string; role: UserRole }> {
    if (username === RESERVED_ADMIN_USERNAME) {
      throw new ConflictException('Username is reserved');
    }
    const existing = await this.usersService.findByUsername(username);
    if (existing) {
      throw new ConflictException('Username already exists');
    }
    const user = await this.usersService.createUser(username, password, 'user');
    return { username: user.username, role: user.role };
  }

  async login(
    username: string,
    password: string,
  ): Promise<{ accessToken: string; username: string; role: UserRole }> {
    const user = await this.usersService.findByUsername(username);
    if (!user || !(await this.usersService.verifyPassword(user, password))) {
      throw new UnauthorizedException('Invalid credentials');
    }
    const payload: JwtPayload = {
      username: user.username,
      sub: user.username,
      role: user.role,
    };
    const accessToken = await this.jwtService.signAsync(payload);
    return { accessToken, username: user.username, role: user.role };
  }

  async verifyToken(token: string): Promise<JwtPayload> {
    return this.jwtService.verifyAsync<JwtPayload>(token);
  }
}
