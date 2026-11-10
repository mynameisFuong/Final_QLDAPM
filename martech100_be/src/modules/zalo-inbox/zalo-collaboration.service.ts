import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  BoardType,
  CreateReminderResponse,
  GroupInfo,
  PollDetail,
  ThreadType,
  ZaloApiError,
} from 'zca-js';
import { isZaloStatusUsable } from '../zalo-personal/zalo-connection-status';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ZALO_PERSONAL_CONNECTOR,
  ZaloPersonalConnector,
} from '../zalo-personal/zalo-personal.connector';
import {
  ZaloCollaborationApi,
  collaborationCapabilities,
} from '../zalo-personal/zalo-collaboration-api';
import { ZaloInboxActionsService } from './zalo-inbox-actions.service';
import { ZaloInboxEventsService } from './zalo-inbox-events.service';
import {
  AddZaloPollOptionsDto,
  CreateZaloPollDto,
  SaveZaloReminderDto,
  VoteZaloPollDto,
  ZaloCollaborationPageDto,
} from './dto/zalo-collaboration.dto';
import { I18nContext } from 'nestjs-i18n';

type Target = Awaited<ReturnType<ZaloCollaborationService['target']>>;

/** Read-through provider state, no optimistic cache or recurring provider polling. */
@Injectable()
export class ZaloCollaborationService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ZALO_PERSONAL_CONNECTOR)
    private readonly connector: ZaloPersonalConnector,
    private readonly actions: ZaloInboxActionsService,
    private readonly events: ZaloInboxEventsService,
  ) {}

  capabilities() {
    return collaborationCapabilities(Boolean(this.connector.collaborationApi));
  }

  async target(ownerId: string, conversationId: string, groupOnly = false) {
    const target = await this.prisma.zaloConversation.findFirst({
      where: { id: conversationId, account: { userId: ownerId } },
      include: { account: true },
    });
    if (!target)
      throw new NotFoundException(
        I18nContext.current()!.t('zalo.conversationNotFound'),
      );
    if (groupOnly && target.threadType !== 'GROUP')
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.pollGroupOnly'),
      );
    return target;
  }

  private api(target: Target): ZaloCollaborationApi {
    if (!this.connector.collaborationApi)
      throw new UnprocessableEntityException({ error: 'UNSUPPORTED' });
    if (
      !isZaloStatusUsable(target.account.status) ||
      !target.account.connectionId
    )
      throw new ServiceUnavailableException({ error: 'ZALO_ACCOUNT_OFFLINE' });
    return this.connector.collaborationApi(target.account.connectionId);
  }

  private type(target: Target) {
    return target.threadType === 'GROUP' ? ThreadType.Group : ThreadType.User;
  }

  private async read<T>(work: () => Promise<T>, timeout = 10000): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        work(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                new ServiceUnavailableException({ error: 'ZALO_READ_TIMEOUT' }),
              ),
            timeout,
          );
        }),
      ]);
    } catch (error) {
      if (error instanceof Error && 'getStatus' in error) throw error;
      throw new BadGatewayException({
        error: 'ZALO_API_ERROR',
        message:
          I18nContext.current()?.t('zalo.collaborationReadFailed') ??
          'Unable to read collaboration data from Zalo. Please try again later.',
        ...(error instanceof ZaloApiError && Number.isFinite(error.code)
          ? { details: { providerCode: error.code } }
          : {}),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async membership(api: ZaloCollaborationApi, target: Target) {
    if (target.threadType !== 'GROUP') return null;
    const group = (
      await this.read(() => api.getGroupInfo(target.threadId), 5000)
    )?.gridInfoMap?.[target.threadId];
    const own = target.account.externalUserId;
    if (!group || group.groupId !== target.threadId || !own)
      throw new ServiceUnavailableException({
        error: 'GROUP_PERMISSION_UNKNOWN',
      });
    if (
      group.creatorId !== own &&
      !group.adminIds?.includes(own) &&
      !group.memberIds?.includes(own) &&
      !group.currentMems?.some((member) => member.id === own)
    )
      throw new ForbiddenException({ error: 'GROUP_MEMBERSHIP_REQUIRED' });
    return group;
  }

  private admin(target: Target, group: GroupInfo) {
    const own = target.account.externalUserId;
    return Boolean(
      own && (group.creatorId === own || group.adminIds?.includes(own)),
    );
  }

  private allowedToCreate(
    target: Target,
    group: GroupInfo | null,
    kind: 'poll' | 'reminder',
  ) {
    if (!group || this.admin(target, group)) return;
    const setting =
      kind === 'poll'
        ? group.setting?.lockCreatePoll
        : group.setting?.lockCreatePost;
    if (setting !== 0)
      throw new ForbiddenException({ error: 'GROUP_CREATE_PERMISSION_DENIED' });
  }

  private future(value: string) {
    if (!/(?:Z|[+-]\d{2}:\d{2})$/.test(value))
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.needUtcOffset'),
      );
    const result = Date.parse(value);
    if (!Number.isFinite(result) || result <= Date.now())
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.mustBeFuture'),
      );
    return result;
  }

  private pollId(id: string) {
    if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id)))
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.pollIdMustBeSafeInt'),
      );
    return Number(id);
  }

  private reminderId(id: string) {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id))
      throw new BadRequestException(
        I18nContext.current()!.t('zalo.invalidReminderId'),
      );
    return id;
  }

  private checkPoll(poll: PollDetail, expected?: number) {
    if (
      !poll ||
      !Number.isSafeInteger(poll.poll_id) ||
      poll.poll_id <= 0 ||
      (expected !== undefined && poll.poll_id !== expected) ||
      !Array.isArray(poll.options) ||
      typeof poll.question !== 'string' ||
      typeof poll.creator !== 'string'
    )
      throw new BadGatewayException({ error: 'ZALO_CONFIRMATION_INVALID' });
    return poll;
  }

  private pollView(poll: PollDetail) {
    this.checkPoll(poll);
    const resultsVisible = !poll.is_hide_vote_preview || Boolean(poll.joined);
    return {
      pollId: String(poll.poll_id),
      creatorId: poll.creator,
      question: poll.question,
      closed: Boolean(poll.closed),
      joined: Boolean(poll.joined),
      allowMultiChoices: Boolean(poll.allow_multi_choices),
      allowAddNewOption: Boolean(poll.allow_add_new_option),
      isAnonymous: Boolean(poll.is_anonymous),
      hideVotePreview: Boolean(poll.is_hide_vote_preview),
      resultsVisible,
      votes: resultsVisible ? poll.num_vote : null,
      expiresAt: poll.expired_time || null,
      providerUpdatedAt: poll.updated_time,
      options: poll.options.map((option) => ({
        optionId: option.option_id,
        content: option.content,
        voted: Boolean(option.voted),
        votes: resultsVisible ? option.votes : null,
        voters: resultsVisible && !poll.is_anonymous ? option.voters : [],
      })),
    };
  }

  /** PollDetail has no groupId. Only accept IDs returned by this group's board. */
  private async boundPoll(
    api: ZaloCollaborationApi,
    target: Target,
    id: number,
    signal?: AbortSignal,
    lookupPage?: number,
  ) {
    for (let page = lookupPage ?? 1; page <= (lookupPage ?? 5); page++) {
      if (signal?.aborted)
        throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
      const list = await api.getListBoard({ page, count: 50 }, target.threadId);
      if (!Array.isArray(list?.items))
        throw new BadGatewayException('Board không hợp lệ.');
      if (
        list.items.some(
          (item) =>
            item.boardType === BoardType.Poll &&
            'poll_id' in item.data &&
            item.data.poll_id === id,
        )
      )
        return this.checkPoll(await api.getPollDetail(id), id);
      if (list.items.length < 50) break;
    }
    throw new NotFoundException({ error: 'POLL_NOT_IN_VERIFIED_GROUP_WINDOW' });
  }

  async polls(
    ownerId: string,
    conversationId: string,
    dto: ZaloCollaborationPageDto,
  ) {
    const target = await this.target(ownerId, conversationId, true);
    const api = this.api(target);
    return this.read(async () => {
      await this.membership(api, target);
      const list = await api.getListBoard(
        { page: dto.page, count: dto.limit },
        target.threadId,
      );
      if (!Array.isArray(list?.items))
        throw new BadGatewayException('Board không hợp lệ.');
      return {
        mode: 'NATIVE',
        conversationId,
        items: list.items
          .filter((item) => item.boardType === BoardType.Poll)
          .map((item) => ({
            ...this.pollView(item.data as PollDetail),
            lookupPage: dto.page,
          })),
        pagination: {
          page: dto.page,
          limit: dto.limit,
          hasMore: list.items.length === dto.limit,
          scope: 'ALL_BOARD_ITEMS',
        },
        observedAt: new Date().toISOString(),
      };
    });
  }

  async poll(
    ownerId: string,
    conversationId: string,
    pollId: string,
    lookupPage?: number,
  ) {
    const id = this.pollId(pollId);
    const target = await this.target(ownerId, conversationId, true);
    const api = this.api(target);
    return this.read(async () => {
      await this.membership(api, target);
      return {
        mode: 'NATIVE',
        conversationId,
        poll: this.pollView(
          await this.boundPoll(api, target, id, undefined, lookupPage),
        ),
        observedAt: new Date().toISOString(),
      };
    });
  }

  private async mutate(
    ownerId: string,
    target: Target,
    requestId: string,
    payload: unknown[],
    work: (
      api: ZaloCollaborationApi,
      group: GroupInfo | null,
      signal: AbortSignal,
    ) => Promise<Prisma.InputJsonObject>,
  ) {
    return this.actions.execute(
      ownerId,
      requestId,
      ['collaboration-c2', target.accountId, target.id, ...payload],
      () => {
        this.api(target);
      },
      async (signal) => {
        const api = this.api(target);
        const group = await this.membership(api, target);
        if (signal.aborted)
          throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
        const result = await work(api, group, signal);
        const response = {
          ...result,
          mode: 'NATIVE',
          confirmed: true,
          conversationId: target.id,
          sourceAccountId: target.accountId,
          observedAt: new Date().toISOString(),
        };
        if (!signal.aborted)
          this.events.emit(ownerId, 'conversation:update', {
            conversationId: target.id,
            sourceAccountId: target.accountId,
            collaboration: response,
          });
        return response;
      },
      20000,
    );
  }

  async createPoll(
    ownerId: string,
    conversationId: string,
    dto: CreateZaloPollDto,
  ) {
    const target = await this.target(ownerId, conversationId, true);
    return this.mutate(
      ownerId,
      target,
      dto.requestId,
      ['CREATE_POLL', dto],
      async (api, group) => {
        this.allowedToCreate(target, group, 'poll');
        const poll = this.checkPoll(
          await api.createPoll(
            {
              question: dto.question,
              options: dto.options,
              expiredTime: dto.expiresAt ? this.future(dto.expiresAt) : 0,
              allowMultiChoices: dto.allowMultiChoices,
              allowAddNewOption: dto.allowAddNewOption,
              hideVotePreview: dto.hideVotePreview,
              isAnonymous: dto.isAnonymous,
            },
            target.threadId,
          ),
        );
        if (
          poll.creator !== target.account.externalUserId ||
          poll.question !== dto.question ||
          dto.options.some(
            (content) =>
              !poll.options.some((option) => option.content === content),
          )
        )
          throw new BadGatewayException({ error: 'ZALO_CONFIRMATION_INVALID' });
        return { action: 'CREATE_POLL', poll: this.pollView(poll) };
      },
    );
  }

  async changePoll(
    ownerId: string,
    conversationId: string,
    pollId: string,
    dto:
      | AddZaloPollOptionsDto
      | VoteZaloPollDto
      | { requestId: string; lookupPage?: number },
    action: 'ADD_OPTIONS' | 'VOTE' | 'CLOSE',
  ) {
    const id = this.pollId(pollId);
    const target = await this.target(ownerId, conversationId, true);
    return this.mutate(
      ownerId,
      target,
      dto.requestId,
      [action, id, dto],
      async (api, group, signal) => {
        const poll = await this.boundPoll(
          api,
          target,
          id,
          signal,
          dto.lookupPage,
        );
        if (
          poll.closed ||
          (poll.expired_time > 0 && poll.expired_time <= Date.now())
        )
          throw new BadRequestException(
            I18nContext.current()!.t('zalo.pollClosedOrExpired'),
          );
        if (
          action === 'CLOSE' &&
          poll.creator !== target.account.externalUserId &&
          !this.admin(target, group!)
        )
          throw new ForbiddenException(
            I18nContext.current()!.t('zalo.onlyAuthorOrAdminCanClosePoll'),
          );
        if (action === 'ADD_OPTIONS') {
          if (!poll.allow_add_new_option)
            throw new ForbiddenException(
              I18nContext.current()!.t('zalo.pollNoAddOptions'),
            );
          const options = (dto as AddZaloPollOptionsDto).options;
          if (
            options.some((value) =>
              poll.options.some((option) => option.content.trim() === value),
            )
          )
            throw new BadRequestException(
              I18nContext.current()!.t('zalo.optionAlreadyExists'),
            );
          if (signal.aborted)
            throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
          const result = await api.addPollOptions({
            pollId: id,
            options: options.map((content) => ({ content, voted: false })),
            votedOptionIds: poll.options
              .filter((option) => option.voted)
              .map((option) => option.option_id),
          });
          if (
            !Array.isArray(result?.options) ||
            options.some(
              (content) =>
                !result.options.some((option) => option.content === content),
            )
          )
            throw new BadGatewayException({
              error: 'ZALO_CONFIRMATION_INVALID',
            });
        } else if (action === 'VOTE') {
          const ids = (dto as VoteZaloPollDto).optionIds;
          if (
            (!poll.allow_multi_choices && ids.length !== 1) ||
            ids.some(
              (value) =>
                !poll.options.some((option) => option.option_id === value),
            )
          )
            throw new BadRequestException(
              I18nContext.current()!.t('zalo.invalidPollChoice'),
            );
          if (signal.aborted)
            throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
          const result = await api.votePoll(id, ids);
          if (
            !Array.isArray(result?.options) ||
            ids.some(
              (value) =>
                !result.options.some(
                  (option) => option.option_id === value && option.voted,
                ),
            )
          )
            throw new BadGatewayException({
              error: 'ZALO_CONFIRMATION_INVALID',
            });
        } else {
          if (signal.aborted)
            throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
          if ((await api.lockPoll(id)) !== '')
            throw new BadGatewayException({
              error: 'ZALO_CONFIRMATION_INVALID',
            });
        }
        // Never claim the current tally from the pre-mutation snapshot.
        let refreshed: PollDetail;
        try {
          refreshed = this.checkPoll(await api.getPollDetail(id), id);
          if (action === 'CLOSE' && !refreshed.closed)
            throw new Error('close not reflected');
          if (
            action === 'ADD_OPTIONS' &&
            (dto as AddZaloPollOptionsDto).options.some(
              (content) =>
                !refreshed.options.some((option) => option.content === content),
            )
          )
            throw new Error('options not reflected');
          if (
            action === 'VOTE' &&
            refreshed.options.some(
              (option) =>
                Boolean(option.voted) !==
                (dto as VoteZaloPollDto).optionIds.includes(option.option_id),
            )
          )
            throw new Error('vote not reflected');
        } catch {
          return { action, pollId: String(id), syncStatus: 'REFRESH_PENDING' };
        }
        return { action, poll: this.pollView(refreshed), syncStatus: 'SYNCED' };
      },
    );
  }

  private reminderView(reminder: CreateReminderResponse, target: Target) {
    if (!reminder || typeof reminder !== 'object')
      throw new BadGatewayException({ error: 'ZALO_CONFIRMATION_INVALID' });
    const isGroup = target.threadType === 'GROUP';
    const id = 'reminderId' in reminder ? reminder.reminderId : reminder.id;
    const threadId = 'toUid' in reminder ? reminder.toUid : reminder.groupId;
    if (
      !reminder ||
      !id ||
      threadId !== target.threadId ||
      !reminder.params?.title ||
      !Number.isFinite(reminder.startTime) ||
      isGroup !== 'groupId' in reminder
    )
      throw new BadGatewayException({ error: 'ZALO_CONFIRMATION_INVALID' });
    return {
      reminderId: String(id),
      creatorId:
        'creatorUid' in reminder ? reminder.creatorUid : reminder.creatorId,
      title: reminder.params.title,
      startsAt: new Date(reminder.startTime).toISOString(),
      timezone: 'Asia/Ho_Chi_Minh',
      repeat: reminder.repeat,
      emoji: reminder.emoji,
      notificationDelivery: 'ZALO_NATIVE',
    };
  }

  private async boundReminder(
    api: ZaloCollaborationApi,
    target: Target,
    id: string,
    signal?: AbortSignal,
    lookupPage?: number,
  ) {
    for (let page = lookupPage ?? 1; page <= (lookupPage ?? 5); page++) {
      if (signal?.aborted)
        throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
      const list = await api.getListReminder(
        { page, count: 50 },
        target.threadId,
        this.type(target),
      );
      if (!Array.isArray(list))
        throw new BadGatewayException('Reminder list không hợp lệ.');
      const found = list.find(
        (item) =>
          String(target.threadType === 'GROUP' ? item.id : item.reminderId) ===
          id,
      );
      if (found) return this.reminderView(found, target);
      if (list.length < 50) break;
    }
    throw new NotFoundException({
      error: 'REMINDER_NOT_IN_VERIFIED_THREAD_WINDOW',
    });
  }

  async reminders(
    ownerId: string,
    conversationId: string,
    dto: ZaloCollaborationPageDto,
  ) {
    const target = await this.target(ownerId, conversationId);
    const api = this.api(target);
    return this.read(async () => {
      await this.membership(api, target);
      const list = await api.getListReminder(
        { page: dto.page, count: dto.limit },
        target.threadId,
        this.type(target),
      );
      if (!Array.isArray(list))
        throw new BadGatewayException('Reminder list không hợp lệ.');
      return {
        mode: 'NATIVE',
        conversationId,
        items: list.map((item) => ({
          ...this.reminderView(item, target),
          lookupPage: dto.page,
        })),
        pagination: {
          page: dto.page,
          limit: dto.limit,
          hasMore: list.length === dto.limit,
        },
        observedAt: new Date().toISOString(),
      };
    });
  }

  async saveReminder(
    ownerId: string,
    conversationId: string,
    dto: SaveZaloReminderDto,
    reminderId?: string,
  ) {
    const target = await this.target(ownerId, conversationId);
    const id =
      reminderId === undefined ? undefined : this.reminderId(reminderId);
    return this.mutate(
      ownerId,
      target,
      dto.requestId,
      ['SAVE_REMINDER', id ?? null, dto],
      async (api, group, signal) => {
        const startTime = this.future(dto.startsAt);
        if (id) {
          const existing = await this.boundReminder(
            api,
            target,
            id,
            signal,
            dto.lookupPage,
          );
          if (existing.creatorId !== target.account.externalUserId)
            throw new ForbiddenException(
              I18nContext.current()!.t('zalo.onlyEditOwnReminder'),
            );
        } else this.allowedToCreate(target, group, 'reminder');
        if (signal.aborted)
          throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
        const options = {
          title: dto.title,
          startTime,
          emoji: dto.emoji,
          repeat: dto.repeat,
        };
        const response = id
          ? await api.editReminder(
              { ...options, topicId: id },
              target.threadId,
              this.type(target),
            )
          : await api.createReminder(
              options,
              target.threadId,
              this.type(target),
            );
        const reminder = this.reminderView(response, target);
        if (
          (id && reminder.reminderId !== id) ||
          reminder.creatorId !== target.account.externalUserId ||
          reminder.title !== dto.title ||
          reminder.repeat !== dto.repeat ||
          Date.parse(reminder.startsAt) !== startTime
        )
          throw new BadGatewayException({ error: 'ZALO_CONFIRMATION_INVALID' });
        return { action: id ? 'UPDATE_REMINDER' : 'CREATE_REMINDER', reminder };
      },
    );
  }

  async cancelReminder(
    ownerId: string,
    conversationId: string,
    reminderId: string,
    requestId: string,
    lookupPage?: number,
  ) {
    const id = this.reminderId(reminderId);
    const target = await this.target(ownerId, conversationId);
    return this.mutate(
      ownerId,
      target,
      requestId,
      ['CANCEL_REMINDER', id, lookupPage ?? null],
      async (api, group, signal) => {
        const existing = await this.boundReminder(
          api,
          target,
          id,
          signal,
          lookupPage,
        );
        if (
          existing.creatorId !== target.account.externalUserId &&
          (!group || !this.admin(target, group))
        )
          throw new ForbiddenException(
            I18nContext.current()!.t('zalo.onlyAuthorOrAdminCanCancelReminder'),
          );
        if (signal.aborted)
          throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
        const confirmation = await api.removeReminder(
          id,
          target.threadId,
          this.type(target),
        );
        // The SDK's number result is undocumented. Verify complete provider-list
        // absence rather than guessing that 0 or a positive value means success.
        if (confirmation !== '') {
          if (
            typeof confirmation !== 'number' ||
            !Number.isFinite(confirmation)
          )
            throw new BadGatewayException({
              error: 'ZALO_CONFIRMATION_UNKNOWN',
            });
          let exhausted = false;
          for (let page = 1; page <= 5; page++) {
            if (signal.aborted)
              throw new ServiceUnavailableException('Tác vụ đã hết hạn.');
            const list = await api.getListReminder(
              { page, count: 50 },
              target.threadId,
              this.type(target),
            );
            if (
              !Array.isArray(list) ||
              list.some(
                (item) =>
                  String(
                    target.threadType === 'GROUP' ? item.id : item.reminderId,
                  ) === id,
              )
            )
              throw new BadGatewayException({
                error: 'ZALO_CONFIRMATION_UNKNOWN',
              });
            if (list.length < 50) {
              exhausted = true;
              break;
            }
          }
          if (!exhausted)
            throw new BadGatewayException({
              error: 'ZALO_CONFIRMATION_UNKNOWN',
            });
        }
        return {
          action: 'CANCEL_REMINDER',
          reminderId: id,
          canceled: true,
          confirmationSource:
            confirmation === '' ? 'PROVIDER_ACK' : 'COMPLETE_PROVIDER_LIST',
        };
      },
    );
  }
}
