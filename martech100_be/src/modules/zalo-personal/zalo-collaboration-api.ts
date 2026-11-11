import type { API } from 'zca-js';

export function collaborationCapabilities(supported: boolean) {
  const native = { mode: supported ? 'NATIVE' : 'UNSUPPORTED', supported };
  return {
    polls: {
      ...native,
      threadTypes: ['GROUP'],
      operations: ['CREATE', 'LIST', 'DETAIL', 'ADD_OPTIONS', 'VOTE', 'CLOSE'],
      membershipLookup: 'GROUP_BOARD',
    },
    reminders: {
      ...native,
      threadTypes: ['USER', 'GROUP'],
      operations: ['CREATE', 'LIST', 'UPDATE', 'CANCEL'],
      timezone: 'Asia/Ho_Chi_Minh',
      participants: { mode: 'UNSUPPORTED', supported: false },
      localFallback: { mode: 'UNSUPPORTED', supported: false },
      notificationDelivery: 'ZALO_NATIVE',
    },
    synchronization: 'REQUEST_REFRESH',
    realtime: 'CONFIRMED_MARTECH_ACTIONS_ONLY',
    lookupLimit: 250,
    explicitLookupPage: true,
  };
}

/** Exact SDK 2.2.0 signatures; never expose the entire session API to callers. */
export type ZaloCollaborationApi = Pick<
  API,
  | 'createPoll'
  | 'addPollOptions'
  | 'votePoll'
  | 'lockPoll'
  | 'getPollDetail'
  | 'getListBoard'
  | 'getGroupInfo'
  | 'createReminder'
  | 'editReminder'
  | 'removeReminder'
  | 'getListReminder'
>;

/**
 * Takes a *resolver* rather than an `API` so the session is looked up when a
 * call is actually made. That is what lets a nick that is `RECONNECTING`
 * when the caller obtains this handle still be waited out instead of
 * failing — see `zalo-connection-status.ts`.
 */
export function collaborationApi(
  resolve: () => Promise<API>,
): ZaloCollaborationApi {
  return {
    createPoll: async (...args) => (await resolve()).createPoll(...args),
    addPollOptions: async (...args) =>
      (await resolve()).addPollOptions(...args),
    votePoll: async (...args) => (await resolve()).votePoll(...args),
    lockPoll: async (...args) => (await resolve()).lockPoll(...args),
    getPollDetail: async (...args) => (await resolve()).getPollDetail(...args),
    getListBoard: async (...args) => (await resolve()).getListBoard(...args),
    getGroupInfo: async (...args) => (await resolve()).getGroupInfo(...args),
    createReminder: async (...args) =>
      (await resolve()).createReminder(...args),
    editReminder: async (...args) => (await resolve()).editReminder(...args),
    removeReminder: async (...args) =>
      (await resolve()).removeReminder(...args),
    getListReminder: async (...args) =>
      (await resolve()).getListReminder(...args),
  };
}
