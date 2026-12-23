import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { OrganizationMemberRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { I18nContext } from 'nestjs-i18n';

const SALT_ROUNDS = 10;

const PUBLIC_USER_SELECT = {
  id: true,
  username: true,
  email: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  private requireMember(dto: CreateUserDto) {
    if (dto.role !== undefined && dto.role !== 'member') {
      throw new ForbiddenException('Không thể tạo thêm quản trị viên hệ thống.');
    }
  }

  async create(dto: CreateUserDto) {
    this.requireMember(dto);
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ username: dto.username }, { email: dto.email }] },
    });
    if (existing) {
      throw new ConflictException(
        I18nContext.current()!.t('users.usernameOrEmailInUse'),
      );
    }

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    return this.prisma.user.create({
      data: {
        username: dto.username,
        email: dto.email,
        passwordHash,
        role: 'member',
      },
      select: PUBLIC_USER_SELECT,
    });
  }

  /**
   * Throws unless `adminUserId` is an ADMIN member of at least one org;
   * returns one such org's id. A user can now admin several orgs — this
   * picks the oldest membership, since this unused-by-the-frontend admin
   * management path has no "active org" of its own to pick from.
   */
  private async organizationForAdmin(adminUserId: string) {
    const membership = await this.prisma.organizationMember.findFirst({
      where: { userId: adminUserId, role: OrganizationMemberRole.ADMIN },
      orderBy: { joinedAt: 'asc' },
      select: { orgId: true },
    });
    if (!membership)
      throw new ForbiddenException(
        I18nContext.current()!.t('users.notOrgAdmin'),
      );
    return { id: membership.orgId };
  }

  async createManagedUser(adminUserId: string, dto: CreateUserDto) {
    this.requireMember(dto);
    const organization = await this.organizationForAdmin(adminUserId);
    const existing = await this.prisma.user.findFirst({
      where: { OR: [{ username: dto.username }, { email: dto.email }] },
    });
    if (existing)
      throw new ConflictException(
        I18nContext.current()!.t('users.usernameOrEmailInUse'),
      );
    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username: dto.username,
          email: dto.email,
          passwordHash,
          role: 'member',
        },
        select: PUBLIC_USER_SELECT,
      });
      await tx.organizationMember.create({
        data: { orgId: organization.id, userId: user.id, role: 'MEMBER' },
      });
      return user;
    });
  }

  async createManagedUsersBulk(adminUserId: string, users: CreateUserDto[]) {
    const organization = await this.organizationForAdmin(adminUserId);
    const results: Array<
      | { index: number; username: string; status: 'created'; user: Awaited<ReturnType<UsersService['findOne']>> }
      | { index: number; username: string; status: 'error'; message: string }
    > = [];

    for (const [index, dto] of users.entries()) {
      try {
        this.requireMember(dto);
        const existing = await this.prisma.user.findFirst({
          where: { OR: [{ username: dto.username }, { email: dto.email }] },
        });
        if (existing) {
          throw new ConflictException(
            I18nContext.current()!.t('users.usernameOrEmailInUse'),
          );
        }
        const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
        const user = await this.prisma.$transaction(async (tx) => {
          const created = await tx.user.create({
            data: {
              username: dto.username,
              email: dto.email,
              passwordHash,
              role: 'member',
            },
            select: PUBLIC_USER_SELECT,
          });
          await tx.organizationMember.create({
            data: { orgId: organization.id, userId: created.id, role: 'MEMBER' },
          });
          return created;
        });
        results.push({ index, username: dto.username, status: 'created', user });
      } catch (error) {
        const message =
          error instanceof ConflictException
            ? (error.getResponse() as { message?: string }).message ??
              error.message
            : error instanceof Error
              ? error.message
              : I18nContext.current()!.t('users.createError');
        results.push({ index, username: dto.username, status: 'error', message });
      }
    }

    return results;
  }

  async findAllManagedUsers(adminUserId: string) {
    const organization = await this.organizationForAdmin(adminUserId);
    const members = await this.prisma.organizationMember.findMany({
      where: { orgId: organization.id },
      select: { userId: true },
    });
    const memberIds = members.map((member) => member.userId);

    const [users, zaloCounts] = await Promise.all([
      this.prisma.user.findMany({
        where: { id: { in: memberIds } },
        select: {
          ...PUBLIC_USER_SELECT,
          _count: {
            select: {
              tiktokAccounts: true,
              pageConnections: true,
              youtubeConnections: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      // ZaloPersonalConnection.userId isn't a declared Prisma relation (see
      // the model comment), so its count can't ride along in `_count` above.
      this.prisma.zaloPersonalConnection.groupBy({
        by: ['userId'],
        where: { userId: { in: memberIds } },
        _count: { _all: true },
      }),
    ]);

    const zaloCountByUserId = new Map(
      zaloCounts.map((row) => [row.userId, row._count._all]),
    );

    return users.map((user) => ({
      ...user,
      _count: {
        ...user._count,
        zaloAccounts: zaloCountByUserId.get(user.id) ?? 0,
      },
    }));
  }

  private async assertManagedUser(adminUserId: string, targetUserId: string) {
    const organization = await this.organizationForAdmin(adminUserId);
    const membership = await this.prisma.organizationMember.findUnique({
      where: { orgId_userId: { orgId: organization.id, userId: targetUserId } },
    });
    if (!membership)
      throw new NotFoundException(
        I18nContext.current()!.t('users.adminNotFound'),
      );
    return membership;
  }

  async updateManagedAdmin(
    adminUserId: string,
    adminId: string,
    dto: UpdateUserDto,
  ) {
    const membership = await this.assertManagedUser(adminUserId, adminId);
    if (membership.userId === adminUserId && dto.role === 'member') {
      throw new ForbiddenException(
        I18nContext.current()!.t('users.cannotDemoteSelf'),
      );
    }
    return this.update(adminId, dto);
  }

  async removeManagedAdmin(adminUserId: string, adminId: string) {
    const membership = await this.assertManagedUser(adminUserId, adminId);

    if (membership.role === OrganizationMemberRole.ADMIN) {
      const adminCount = await this.prisma.organizationMember.count({
        where: { orgId: membership.orgId, role: OrganizationMemberRole.ADMIN },
      });
      if (adminCount <= 1) {
        throw new ConflictException(
          I18nContext.current()!.t('users.cannotDeleteLastAdmin'),
        );
      }
    }

    const result = await this.remove(adminId);
    await this.prisma.organizationMember.delete({
      where: { orgId_userId: { orgId: membership.orgId, userId: adminId } },
    });
    return result;
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: PUBLIC_USER_SELECT,
    });
    if (!user) {
      throw new NotFoundException(
        I18nContext.current()!.t('users.userNotFound'),
      );
    }
    return user;
  }

  async findManagedAdmin(adminUserId: string, adminId: string) {
    await this.assertManagedUser(adminUserId, adminId);
    return this.findOne(adminId);
  }

  async update(id: string, dto: UpdateUserDto) {
    const current = await this.findOne(id);
    const { password, role, ...rest } = dto;
    if (role !== undefined && role !== current.role) {
      throw new ForbiddenException('Không thể thay đổi vai trò hệ thống.');
    }
    return this.prisma.user.update({
      where: { id },
      data: {
        ...rest,
        ...(password ? { passwordHash: await bcrypt.hash(password, SALT_ROUNDS) } : {}),
      },
      select: PUBLIC_USER_SELECT,
    });
  }

  async remove(id: string) {
    const current = await this.findOne(id);
    if (current.role === 'admin') {
      throw new ForbiddenException('Không thể xóa quản trị viên hệ thống.');
    }
    const dependencies = await Promise.all([
      this.prisma.facebookToken.findUnique({
        where: { userId: id },
        select: { id: true },
      }),
      this.prisma.facebookPageConnection.findFirst({
        where: { userId: id },
        select: { id: true },
      }),
      this.prisma.facebookOAuthState.findFirst({
        where: { userId: id },
        select: { id: true },
      }),
      this.prisma.customerNote.findFirst({
        where: { userId: id },
        select: { id: true },
      }),
      this.prisma.facebookConnection.findFirst({
        where: { userId: id },
        select: { id: true },
      }),
      this.prisma.pageAccessRequest.findFirst({
        where: { OR: [{ userId: id }, { reviewedBy: id }] },
        select: { id: true },
      }),
      this.prisma.userPagePermission.findFirst({
        where: { userId: id },
        select: { id: true },
      }),
      this.prisma.tikTokAccount.findFirst({
        where: { connectedById: id },
        select: { id: true },
      }),
    ]);
    if (dependencies.some(Boolean)) {
      throw new ConflictException(
        I18nContext.current()!.t('users.cannotDeleteHasRelatedRecords'),
      );
    }
    await this.prisma.user.delete({ where: { id } });
  }
}
