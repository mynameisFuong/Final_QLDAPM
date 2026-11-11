import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZALO_GROUP_MAX_MEMBERS_PER_REQUEST,
  ZaloGroupMutation,
  ZaloPersonalConnector,
  ZaloPersonalConversationProfile,
} from '../zalo-personal/zalo-personal.connector';
import { ZaloGroupMembersService } from '../zalo-personal/zalo-group-members.service';
import { safeZaloImage } from '../zalo-personal/zalo-customer-identity.resolver';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';
import {
  CreateZaloGroupDto,
  RenameZaloGroupDto,
  SearchZaloGroupCandidatesDto,
  ZaloGroupMembersDto,
} from './dto/manage-zalo-group.dto';
import { IncomingZaloFile } from './zalo-upload-validation';
import { I18nContext } from 'nestjs-i18n';

export const ZALO_GROUP_AVATAR_BYTES = 5 * 1024 * 1024;

/** zca-js's group avatar uploader declares image/jpeg. Accept real JPEG only. */
export function validateGroupAvatar(file: IncomingZaloFile) {
  const b = file?.buffer;
  if (
    !b ||
    b.length < 12 ||
    b.length > ZALO_GROUP_AVATAR_BYTES ||
    file.mimetype !== 'image/jpeg' ||
    !/^[^\x00-\x1f/\\]{1,180}\.jpe?g$/i.test(file.originalname) ||
    b[0] !== 255 ||
    b[1] !== 216 ||
    b[b.length - 2] !== 255 ||
    b[b.length - 1] !== 217
  )
    throw new BadRequestException(
      I18nContext.current()!.t('zalo.groupImageInvalidJpeg'),
    );
  let at = 2;
  while (at + 4 < b.length) {
    if (b[at++] !== 255) break;
    while (b[at] === 255) at++;
    const marker = b[at++];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (at + 2 > b.length) break;
    const size = b.readUInt16BE(at);
    if (size < 2 || at + size > b.length) break;
    if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
      const height = b.readUInt16BE(at + 3);
      const width = b.readUInt16BE(at + 5);
      if (width > 0 && height > 0 && width <= 10000 && height <= 10000)
        return { image: b, width, height };
      break;
    }
    at += size;
  }
  throw new BadRequestException(
    I18nContext.current()!.t('zalo.cannotReadJpegSize'),
  );
}

@Injectable()
export class ZaloGroupManagementService {
  private readonly logger = new Logger(ZaloGroupManagementService.name);
  private readonly active = new Set<string>();
  private readonly reconciliations = new Map<string, Promise<unknown>>();
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly actions: ZaloInboxActionsService,
    private readonly members: ZaloGroupMembersService,
    private readonly events: ZaloInboxEventsService,
  ) {}

  async candidates(ownerId: string, dto: SearchZaloGroupCandidatesDto) {
    await this.account(ownerId, dto.sourceAccountId);
    const where = {
      accountId: dto.sourceAccountId,
      account: { userId: ownerId },
      OR: [{ name: { contains: dto.q } }, { zaloUserId: { contains: dto.q } }],
    };
    const rows = await this.prisma.zaloFriend.findMany({
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      skip: (dto.page - 1) * dto.limit,
      take: dto.limit + 1,
      select: { id: true, zaloUserId: true, name: true, avatar: true },
    });
    return {
      source: 'FRIEND_CACHE',
      sourceAccountId: dto.sourceAccountId,
      items: rows.slice(0, dto.limit).map((row) => ({
        friendId: row.id,
        userId: row.zaloUserId,
        name: row.name,
        avatarUrl: safeZaloImage(row.avatar),
      })),
      pagination: {
        page: dto.page,
        limit: dto.limit,
        hasMore: rows.length > dto.limit,
      },
    };
  }

  async create(ownerId: string, dto: CreateZaloGroupDto) {
    const account = await this.account(ownerId, dto.sourceAccountId);
    return this.mutate(ownerId, account, dto.requestId, {
      action: 'CREATE',
      name: dto.name,
      memberIds: dto.memberIds,
    });
  }

  async actionStatus(ownerId: string, requestId: string) {
    const status = await this.actions.status(ownerId, requestId);
    const result = status.result as Record<string, unknown> | null;
    if (
      (status.status !== 'SUCCESS' || !result?.conversationId) &&
      result?.action === 'CREATE' &&
      result.intent
    ) {
      await this.reconcile(
        ownerId,
        result.intent as unknown as CreateZaloGroupDto,
      );
      return this.actions.status(ownerId, requestId);
    }
    return {
      ...status,
      ...(status.status === 'UNCERTAIN' && !result
        ? {
            errorCode: 'LEGACY_ACTION_CONTEXT_MISSING',
            message:
              'Tác vụ cũ thiếu payload/lỗi provider. Gửi nguyên payload tới POST /inbox/zalo/groups/reconcile để đối soát; không tạo lại nhóm.',
            canReconcile: true,
          }
        : {}),
    };
  }

  async reconcile(ownerId: string, dto: CreateZaloGroupDto) {
    const key = `${ownerId}:${dto.requestId}`;
    const pending = this.reconciliations.get(key);
    if (pending) return pending;
    const task = this.reconcileGroup(ownerId, dto);
    this.reconciliations.set(key, task);
    try {
      return await task;
    } finally {
      this.reconciliations.delete(key);
    }
  }

  private async reconcileGroup(ownerId: string, dto: CreateZaloGroupDto) {
    const where = { ownerId_requestId: { ownerId, requestId: dto.requestId } };
    const action = await this.prisma.zaloInboxAction.findUnique({ where });
    if (!action) throw new NotFoundException('Không tìm thấy tác vụ.');
    const hash = createHash('sha256')
      .update(
        JSON.stringify([
          'group-management',
          dto.sourceAccountId,
          { action: 'CREATE', name: dto.name, memberIds: dto.memberIds },
        ]),
      )
      .digest('hex');
    if (hash !== action.payloadHash)
      throw new ConflictException('Payload không khớp tác vụ tạo nhóm gốc.');
    const previous =
      action.response &&
      typeof action.response === 'object' &&
      !Array.isArray(action.response)
        ? action.response
        : {};
    if (
      action.status === 'FAILED' ||
      (action.status === 'SUCCESS' && previous.conversationId)
    )
      return this.actions.status(ownerId, dto.requestId);
    const intent = { ...dto, confirm: true };
    const account = await this.account(ownerId, dto.sourceAccountId);
    const unresolved = async (
      code: string,
      message: string,
      diagnostics?: Record<string, number>,
    ) => {
      // Do not overwrite a late provider receipt or another reconciliation.
      await this.prisma.zaloInboxAction.updateMany({
        where: {
          ownerId,
          requestId: dto.requestId,
          updatedAt: action.updatedAt,
          status: action.status,
        },
        data: {
          response: {
            ...previous,
            action: 'CREATE',
            sourceAccountId: account.id,
            intent,
            errorCode: code,
            message,
            canReconcile: true,
            ...(diagnostics ? { reconciliation: diagnostics } : {}),
          },
        },
      });
      this.logger.warn({
        event: 'zalo.group.reconciliation.unresolved',
        requestId: dto.requestId,
        code,
        ...diagnostics,
      });
      return this.actions.status(ownerId, dto.requestId);
    };
    if (this.active.has(`${ownerId}:${account.id}:CREATE`))
      return unresolved(
        'GROUP_ACTION_RUNNING',
        'Lệnh tạo nhóm vẫn đang xử lý; không gửi lại.',
      );
    if (!isZaloStatusUsable(account.status) || !account.connectionId)
      return unresolved(
        'ZALO_ACCOUNT_OFFLINE',
        'Tài khoản nguồn đang offline. Kết nối lại đúng nick rồi đối soát tiếp.',
      );
    try {
      const confirmedGroupId =
        previous.confirmed === true &&
        typeof previous.groupId === 'string' &&
        /^[1-9]\d{0,31}$/.test(previous.groupId)
          ? previous.groupId
          : undefined;
      const groups = await this.readTimeout(
        this.connector.listGroups(
          account.connectionId,
          confirmedGroupId ? [confirmedGroupId] : undefined,
        ),
      );
      // Name is only a prefilter. Identity, exact membership and creation time
      // must independently match before adopting a group for an old request.
      const candidates = groups.filter(
        (group) =>
          group.displayName === dto.name ||
          (previous.confirmed === true && previous.groupId === group.threadId),
      );
      const matches: NonNullable<ZaloPersonalConversationProfile['group']>[] =
        [];
      const diagnostics = {
        totalGroups: groups.length,
        namedCandidates: candidates.length,
        checked: 0,
        creatorMismatch: 0,
        membershipMismatch: 0,
        creationTimeMissing: 0,
        creationTimeMismatch: 0,
        metadataUnavailable: 0,
      };
      if (candidates.length > 20)
        return unresolved(
          'GROUP_RECONCILIATION_LIMIT',
          'Có quá nhiều nhóm cùng tên để đối soát an toàn trong một yêu cầu. Không tạo lại nhóm.',
          diagnostics,
        );
      const deadline = Date.now() + 8000;
      for (const candidate of candidates) {
        if (Date.now() >= deadline)
          return unresolved(
            'GROUP_RECONCILIATION_TIMEOUT',
            'Chưa đọc đủ metadata nhóm trong thời gian chờ. Giữ yêu cầu để đối soát tiếp.',
            diagnostics,
          );
        let profile: ZaloPersonalConversationProfile;
        try {
          profile = await this.profile(
            account.connectionId,
            candidate.threadId,
          );
        } catch {
          diagnostics.metadataUnavailable++;
          continue;
        }
        diagnostics.checked++;
        const group = profile.group!;
        const timestamp =
          typeof group.createdAt === 'number'
            ? group.createdAt < 1e12
              ? group.createdAt * 1000
              : group.createdAt
            : NaN;
        const ids = new Set(group.members.map((member) => member.userId));
        const expected = new Set([account.externalUserId!, ...dto.memberIds]);
        const receiptMatch =
          previous.confirmed === true && previous.groupId === group.groupId;
        const historicalMatch =
          group.creatorId === account.externalUserId &&
          Number.isFinite(timestamp) &&
          timestamp >= action.createdAt.getTime() - 5000 &&
          timestamp <= action.createdAt.getTime() + 120000 &&
          group.totalMembers === expected.size &&
          ids.size === expected.size &&
          [...expected].every((id) => ids.has(id));
        if (group.creatorId !== account.externalUserId)
          diagnostics.creatorMismatch++;
        if (!Number.isFinite(timestamp)) diagnostics.creationTimeMissing++;
        else if (
          timestamp < action.createdAt.getTime() - 5000 ||
          timestamp > action.createdAt.getTime() + 120000
        )
          diagnostics.creationTimeMismatch++;
        if (
          group.totalMembers !== expected.size ||
          ids.size !== expected.size ||
          ![...expected].every((id) => ids.has(id))
        )
          diagnostics.membershipMismatch++;
        if (receiptMatch || historicalMatch) matches.push(group);
      }
      if (diagnostics.metadataUnavailable && !confirmedGroupId)
        return unresolved(
          'GROUP_RECONCILIATION_UNAVAILABLE',
          'Zalo chưa trả đủ metadata các nhóm ứng viên để đối soát duy nhất. Không tạo lại nhóm.',
          diagnostics,
        );
      if (matches.length !== 1)
        return unresolved(
          matches.length ? 'GROUP_MATCH_AMBIGUOUS' : 'GROUP_NOT_VERIFIED',
          'Chưa xác minh duy nhất nhóm theo tài khoản, thành viên và thời điểm tạo. Không có nhóm trong danh sách không chứng minh tạo thất bại; tiếp tục đối soát, không tạo lại.',
          diagnostics,
        );
      const group = matches[0];
      const data = {
        displayName: group.name,
        avatarUrl: safeZaloImage(group.avatarUrl),
        groupMemberCount: group.totalMembers,
        groupMetadataSyncedAt: new Date(),
      };
      const conversation = await this.prisma.zaloConversation.upsert({
        where: {
          accountId_threadId: {
            accountId: account.id,
            threadId: group.groupId,
          },
        },
        create: {
          accountId: account.id,
          threadId: group.groupId,
          threadType: 'GROUP',
          ...data,
        },
        update: data,
      });
      const response = {
        confirmed: true,
        action: 'CREATE',
        sourceAccountId: account.id,
        groupId: group.groupId,
        conversationId: conversation.id,
        succeededMemberIds: dto.memberIds.filter((id) =>
          group.members.some((m) => m.userId === id),
        ),
        failedMemberIds: dto.memberIds.filter(
          (id) => !group.members.some((m) => m.userId === id),
        ),
        partial: dto.memberIds.some(
          (id) => !group.members.some((m) => m.userId === id),
        ),
        syncStatus: 'SYNCED',
        intent,
        reconciled: true,
      };
      await this.prisma.zaloInboxAction.update({
        where,
        data: { status: 'SUCCESS', response },
      });
      this.members.remember(
        ownerId,
        account.id,
        group.groupId,
        group.members,
        group.totalMembers,
        group,
      );
      this.events.emit(ownerId, 'conversation:update', {
        conversationId: conversation.id,
        sourceAccountId: account.id,
        groupId: group.groupId,
      });
      return this.actions.status(ownerId, dto.requestId);
    } catch (error) {
      return unresolved(
        error instanceof Error && error.message === 'GROUP_READ_TIMEOUT'
          ? 'GROUP_RECONCILIATION_TIMEOUT'
          : 'GROUP_RECONCILIATION_UNAVAILABLE',
        'Không đọc được đầy đủ thông tin nhóm từ Zalo hoặc chưa lưu được đồng bộ. Kiểm tra session và đối soát lại; không tạo lại.',
      );
    }
  }

  private async readTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('GROUP_READ_TIMEOUT')),
            15000,
          );
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async changeMembers(
    ownerId: string,
    conversationId: string,
    dto: ZaloGroupMembersDto,
    action: 'ADD' | 'REMOVE' | 'GRANT_ADMIN' | 'REVOKE_ADMIN',
  ) {
    const group = await this.target(ownerId, conversationId);
    return this.mutate(ownerId, group.account, dto.requestId, {
      action,
      groupId: group.threadId,
      memberIds: dto.memberIds,
    });
  }

  async rename(
    ownerId: string,
    conversationId: string,
    dto: RenameZaloGroupDto,
  ) {
    const group = await this.target(ownerId, conversationId);
    return this.mutate(ownerId, group.account, dto.requestId, {
      action: 'RENAME',
      groupId: group.threadId,
      name: dto.name,
    });
  }

  async avatar(
    ownerId: string,
    conversationId: string,
    requestId: string,
    file: IncomingZaloFile,
  ) {
    const image = validateGroupAvatar(file);
    const group = await this.target(ownerId, conversationId);
    return this.mutate(ownerId, group.account, requestId, {
      action: 'AVATAR',
      groupId: group.threadId,
      ...image,
    });
  }

  private async account(ownerId: string, sourceAccountId: string) {
    const account = await this.prisma.zaloPersonalConnection.findFirst({
      where: { id: sourceAccountId, userId: ownerId },
      select: {
        id: true,
        connectionId: true,
        status: true,
        externalUserId: true,
      },
    });
    if (!account)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.accountNotFound'),
      );
    return account;
  }

  private async target(ownerId: string, conversationId: string) {
    const group = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId: ownerId } },
      include: { account: true },
    });
    if (!group)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.groupNotFound'),
      );
    if (group.threadType !== 'GROUP')
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.notAGroupConversation'),
      );
    return group;
  }

  private async validateSourceMembers(
    ownerId: string,
    account: Awaited<ReturnType<ZaloGroupManagementService['account']>>,
    memberIds: string[],
  ) {
    if (
      !memberIds.length ||
      memberIds.length > ZALO_GROUP_MAX_MEMBERS_PER_REQUEST ||
      new Set(memberIds).size !== memberIds.length ||
      memberIds.some((id) => !/^[1-9]\d{0,31}$/.test(id))
    )
      throw new BadRequestException(
        'Danh sách thành viên không hợp lệ (1–50 UID duy nhất).',
      );
    if (!account.externalUserId)
      throw new ServiceUnavailableException(
        'Chưa xác minh danh tính tài khoản Zalo nguồn.',
      );
    if (memberIds.includes(account.externalUserId))
      throw new BadRequestException(
        'Không thêm chính tài khoản Zalo nguồn vào danh sách thành viên.',
      );
    const friends = await this.prisma.zaloFriend.findMany({
      where: {
        accountId: account.id,
        account: { userId: ownerId },
        zaloUserId: { in: memberIds },
      },
      select: { zaloUserId: true },
    });
    const allowed = new Set(friends.map((friend) => friend.zaloUserId));
    if (memberIds.some((id) => !allowed.has(id)))
      throw new BadRequestException({
        code: 'MEMBER_NOT_IN_SOURCE_ACCOUNT',
        message:
          'Thành viên phải có trong danh bạ đã đồng bộ của tài khoản Zalo nguồn. Hãy đồng bộ danh bạ trước khi chọn lại.',
      });
  }

  private async profile(connectionId: string, groupId: string) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const profile = await Promise.race([
        this.connector.fetchConversationProfile({
          connectionId,
          threadId: groupId,
          threadType: 'GROUP',
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new ServiceUnavailableException(
                  'Zalo phản hồi thông tin nhóm chậm.',
                ),
              ),
            5000,
          );
        }),
      ]);
      if (profile?.group?.groupId !== groupId)
        throw new ServiceUnavailableException(
          'Không xác minh được thông tin nhóm.',
        );
      return profile;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async mutate(
    ownerId: string,
    account: Awaited<ReturnType<ZaloGroupManagementService['account']>>,
    requestId: string,
    input: ZaloGroupMutation,
  ) {
    const payload =
      input.action === 'AVATAR'
        ? {
            ...input,
            image: createHash('sha256').update(input.image).digest('hex'),
          }
        : input;
    const key = `${ownerId}:${account.id}:${input.action === 'CREATE' ? 'CREATE' : input.groupId}`;
    return this.actions.execute(
      ownerId,
      requestId,
      ['group-management', account.id, payload],
      async () => {
        if (!this.connector.mutateGroup)
          throw new UnprocessableEntityException({
            code: 'UNSUPPORTED',
            message: I18nContext.current()!.t(
              'zalo.groupManagementUnsupported',
            ),
          });
        if (!isZaloStatusUsable(account.status) || !account.connectionId)
          throw new ServiceUnavailableException({
            code: 'ZALO_ACCOUNT_OFFLINE',
            message: 'Tài khoản Zalo đang offline.',
          });
        if (this.active.has(key))
          throw new ConflictException(
            I18nContext.current()!.t('zalo.groupOperationInProgress'),
          );
        if (input.action === 'CREATE' || input.action === 'ADD')
          await this.validateSourceMembers(ownerId, account, input.memberIds);
      },
      async (signal) => {
        if (this.active.has(key))
          throw new ConflictException(
            I18nContext.current()!.t('zalo.groupOperationInProgress'),
          );
        this.active.add(key);
        try {
          if (input.action === 'CREATE')
            await this.prisma.zaloInboxAction.update({
              where: { ownerId_requestId: { ownerId, requestId } },
              data: {
                response: {
                  action: 'CREATE',
                  sourceAccountId: account.id,
                  intent: {
                    sourceAccountId: account.id,
                    requestId,
                    confirm: true,
                    name: input.name,
                    memberIds: input.memberIds,
                  },
                },
              },
            });
          if (input.action !== 'CREATE') {
            const profile = await this.profile(
              account.connectionId!,
              input.groupId,
            );
            const group = profile.group!;
            if (
              input.action === 'ADD' &&
              group.maxMembers !== null &&
              Number.isInteger(group.maxMembers)
            ) {
              const additions = input.memberIds.filter(
                (id) => !group.members.some((member) => member.userId === id),
              );
              if (group.totalMembers + additions.length > group.maxMembers!)
                throw new BadRequestException({
                  code: 'GROUP_MEMBER_LIMIT',
                  message:
                    'Danh sách vượt giới hạn thành viên thực tế của nhóm Zalo.',
                });
            }
            if (!account.externalUserId || !group.creatorId)
              throw new ServiceUnavailableException({
                code: 'GROUP_PERMISSION_UNKNOWN',
                message: 'Chưa xác minh được quyền thành viên nhóm.',
              });
            const admin =
              group.creatorId === account.externalUserId ||
              group.adminIds.includes(account.externalUserId);
            if (
              input.action === 'GRANT_ADMIN' ||
              input.action === 'REVOKE_ADMIN'
            ) {
              if (group.creatorId !== account.externalUserId)
                throw new ForbiddenException({
                  code: 'GROUP_PERMISSION_DENIED',
                  message: I18nContext.current()!.t(
                    'zalo.onlyOwnerChangeAdminRole',
                  ),
                });
              if (
                input.memberIds.includes(group.creatorId) ||
                input.memberIds.some(
                  (id) => !group.members.some((member) => member.userId === id),
                )
              )
                throw new BadRequestException(
                  I18nContext.current()!.t('zalo.onlyChangeVerifiedMemberRole'),
                );
            }
            if (input.action !== 'ADD' && !admin)
              throw new ForbiddenException({
                code: 'GROUP_PERMISSION_DENIED',
                message: I18nContext.current()!.t('zalo.requiresOwnerOrAdmin'),
              });
            if (
              input.action === 'REMOVE' &&
              input.memberIds.includes(group.creatorId)
            )
              throw new ForbiddenException(
                I18nContext.current()!.t('zalo.cannotRemoveOwner'),
              );
          }
          if (signal.aborted)
            throw new ServiceUnavailableException(
              'Thao tác đã hết thời gian; không tự thử lại.',
            );
          const confirmed = await this.connector.mutateGroup!(
            account.connectionId!,
            input,
          );
          if (
            typeof confirmed.groupId !== 'string' ||
            !/^[1-9]\d{0,31}$/.test(confirmed.groupId) ||
            (input.action !== 'CREATE' && confirmed.groupId !== input.groupId)
          )
            throw new ServiceUnavailableException(
              'Zalo chưa xác nhận đúng nhóm.',
            );
          const receipt = {
            confirmed: true,
            action: input.action,
            sourceAccountId: account.id,
            groupId: confirmed.groupId,
            conversationId: null as string | null,
            succeededMemberIds: confirmed.succeededMemberIds,
            failedMemberIds: confirmed.failedMemberIds,
            unknownMemberIds:
              'memberIds' in input
                ? input.memberIds.filter(
                    (id) =>
                      !confirmed.succeededMemberIds.includes(id) &&
                      !confirmed.failedMemberIds.includes(id),
                  )
                : [],
            partial:
              confirmed.failedMemberIds.length > 0 ||
              ('memberIds' in input &&
                input.memberIds.some(
                  (id) => !confirmed.succeededMemberIds.includes(id),
                )),
            syncStatus: 'SYNC_PENDING',
            ...(input.action === 'CREATE'
              ? {
                  intent: {
                    sourceAccountId: account.id,
                    requestId,
                    confirm: true,
                    name: input.name,
                    memberIds: input.memberIds,
                  },
                }
              : {}),
          };
          // Persist provider evidence before metadata reads or Inbox writes.
          // A late completion after HTTP timeout still leaves a recoverable receipt.
          await this.prisma.zaloInboxAction
            .update({
              where: { ownerId_requestId: { ownerId, requestId } },
              data: { response: receipt },
            })
            .catch(() => {
              throw new ServiceUnavailableException({
                ...receipt,
                code: 'GROUP_RECEIPT_PERSISTENCE_FAILED',
                message:
                  'Zalo đã xác nhận nhóm nhưng chưa lưu được kết quả. Không tạo lại nhóm; đồng bộ Inbox để khôi phục.',
              });
            });
          // Provider confirmation precedes all group DB/cache updates.
          let profile: ZaloPersonalConversationProfile | null = null;
          try {
            profile = await this.profile(
              account.connectionId!,
              confirmed.groupId,
            );
          } catch {
            /* Action confirmed, metadata will be refreshed later. */
          }
          const metadata = profile?.group;
          const data = metadata
            ? {
                displayName: metadata.name,
                avatarUrl: safeZaloImage(metadata.avatarUrl),
                groupMemberCount: metadata.totalMembers,
                groupMetadataSyncedAt: new Date(),
              }
            : input.action === 'RENAME' || input.action === 'CREATE'
              ? { displayName: input.name }
              : {};
          const conversation = await this.prisma.zaloConversation
            .upsert({
              where: {
                accountId_threadId: {
                  accountId: account.id,
                  threadId: confirmed.groupId,
                },
              },
              create: {
                accountId: account.id,
                threadId: confirmed.groupId,
                threadType: 'GROUP',
                ...data,
              },
              update: data,
            })
            .catch(() => {
              throw new ServiceUnavailableException({
                ...receipt,
                code: 'GROUP_SYNC_FAILED',
                message:
                  'Zalo đã xác nhận nhóm nhưng chưa đồng bộ được Inbox. Không tạo lại nhóm; kiểm tra tác vụ và đồng bộ lại.',
              });
            });
          if (metadata)
            this.members.remember(
              ownerId,
              account.id,
              confirmed.groupId,
              metadata.members,
              metadata.totalMembers,
              metadata,
            );
          else this.members.invalidate(ownerId, account.id, confirmed.groupId);
          this.events.emit(ownerId, 'conversation:update', {
            conversationId: conversation.id,
            sourceAccountId: account.id,
            groupId: confirmed.groupId,
            groupMetadata: metadata
              ? {
                  name: metadata.name,
                  avatarUrl: safeZaloImage(metadata.avatarUrl),
                  totalMembers: metadata.totalMembers,
                }
              : null,
          });
          const response = {
            ...receipt,
            conversationId: conversation.id,
            syncStatus: metadata ? 'SYNCED' : 'METADATA_PENDING',
            group: metadata
              ? {
                  groupId: metadata.groupId,
                  name: metadata.name,
                  avatarUrl: safeZaloImage(metadata.avatarUrl),
                  totalMembers: metadata.totalMembers,
                  maxMembers: metadata.maxMembers ?? null,
                  members: metadata.members.map((member) => ({
                    userId: member.userId,
                    displayName: member.displayName,
                    avatarUrl: safeZaloImage(member.avatarUrl),
                    isAdmin: member.isAdmin ?? null,
                  })),
                }
              : null,
          };
          await this.prisma.zaloInboxAction.update({
            where: { ownerId_requestId: { ownerId, requestId } },
            data: {
              response,
              ...(input.action === 'CREATE'
                ? { status: 'SUCCESS' as const }
                : {}),
            },
          });
          return response;
        } catch (error) {
          if (input.action === 'CREATE') {
            const failure =
              error instanceof HttpException ? error.getResponse() : null;
            const details =
              failure && typeof failure === 'object'
                ? (failure as Record<string, unknown>)
                : {};
            const rejected =
              details.providerRejected === true &&
              typeof details.providerCode === 'number' &&
              Number.isFinite(details.providerCode) &&
              details.providerCode !== 0;
            const code =
              typeof details.code === 'string' && /^[A-Z_]+$/.test(details.code)
                ? details.code
                : 'GROUP_PROVIDER_OUTCOME_UNKNOWN';
            const where = { ownerId_requestId: { ownerId, requestId } };
            try {
              const stored = await this.prisma.zaloInboxAction.findUnique({
                where,
              });
              const previous =
                stored?.response &&
                typeof stored.response === 'object' &&
                !Array.isArray(stored.response)
                  ? stored.response
                  : {};
              if (
                stored &&
                stored.status !== 'SUCCESS' &&
                previous.confirmed !== true
              )
                await this.prisma.zaloInboxAction.update({
                  where,
                  data: {
                    ...(rejected ? { status: 'FAILED' as const } : {}),
                    response: {
                      ...previous,
                      providerOutcome: {
                        code,
                        ...(rejected
                          ? { providerCode: details.providerCode as number }
                          : {}),
                      },
                      ...(rejected
                        ? {
                            providerRejected: true,
                            providerCode: details.providerCode as number,
                            code,
                            message: `Zalo từ chối tạo nhóm (mã ${details.providerCode}).`,
                          }
                        : {}),
                    },
                  },
                });
            } catch {
              /* Preserve the original failure when the ledger is unavailable. */
            }
            this.logger.warn({
              event: 'zalo.group.create.unconfirmed',
              requestId,
              code,
              ...(rejected ? { providerCode: details.providerCode } : {}),
            });
          }
          throw error;
        } finally {
          this.active.delete(key);
        }
      },
      20000,
    );
  }
}
