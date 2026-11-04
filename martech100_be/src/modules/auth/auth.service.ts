import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { AuthenticatedUser } from '../../common/types/authenticated-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import { ActivityLogService } from '../activity-log/activity-log.service';
import { UsersService } from '../users/users.service';
import { RegisterDto } from './dto/register.dto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly activityLog: ActivityLogService,
  ) {}

  /** Used by LocalStrategy. Returns the user without the hash, or null. */
  async validateUser(
    username: string,
    password: string,
  ): Promise<AuthenticatedUser | null> {
    const user = await this.prisma.user.findUnique({ where: { username } });
    if (!user) {
      void this.activityLog.record('LOGIN_FAILED', {
        metadata: { usernameAttempted: username },
      });
      return null;
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      void this.activityLog.record('LOGIN_FAILED', {
        metadata: { usernameAttempted: username },
      });
      return null;
    }

    return {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
    };
  }

  /** Issues a JWT for an already-validated user (set on req.user by Passport). */
  login(user: AuthenticatedUser) {
    void this.activityLog.record('LOGIN_SUCCESS', { userId: user.id });
    return {
      access_token: this.jwtService.sign(user),
      user,
    };
  }

  /**
   * Self-service signup. Delegates to UsersService.create for the uniqueness
   * check and password hashing, then logs the new user straight in so the
   * client gets the same { access_token, user } shape as /auth/login.
   *
   * RegisterDto has no `role` field on purpose — a public caller must not be
   * able to grant itself `admin`, so the role always falls back to `member`.
   */
  async register(dto: RegisterDto) {
    const created = await this.usersService.create({
      username: dto.username,
      email: dto.email,
      password: dto.password,
    });

    const user: AuthenticatedUser = {
      id: created.id,
      username: created.username,
      email: created.email,
      role: created.role,
    };

    return this.login(user);
  }
}
