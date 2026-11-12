import { Injectable } from '@nestjs/common';

export type JournalCapability = 'readFeed' | 'readUserPosts' | 'readPostMedia';
export type JournalResult<T> =
  | { status: 'UNSUPPORTED'; reason: string }
  | { status: 'EMPTY'; items: []; nextCursor: null }
  | { status: 'ERROR'; errorCode: string; retryable: boolean }
  | { status: 'AVAILABLE'; items: T[]; nextCursor: string | null };

export interface JournalContext {
  userId: string;
  accountIds: string[];
}

/** A future implementation requires a verified API AND permission for the context. */
export interface JournalProvider {
  readonly capabilities: Readonly<Record<JournalCapability, boolean>>;
  readFeed(context: JournalContext): Promise<JournalResult<unknown>>;
  readUserPosts(
    context: JournalContext,
    zaloUserId: string,
  ): Promise<JournalResult<unknown>>;
  readPostMedia(
    context: JournalContext,
    postId: string,
  ): Promise<JournalResult<unknown>>;
}

export const JOURNAL_PROVIDER = Symbol('JOURNAL_PROVIDER');

@Injectable()
export class UnsupportedJournalProvider implements JournalProvider {
  readonly capabilities = Object.freeze({
    readFeed: false,
    readUserPosts: false,
    readPostMedia: false,
  });

  async readFeed(): Promise<JournalResult<unknown>> {
    return {
      status: 'UNSUPPORTED',
      reason: 'NO_VERIFIED_AUTHORIZED_JOURNAL_API',
    };
  }

  readUserPosts() {
    return this.readFeed();
  }

  readPostMedia() {
    return this.readFeed();
  }
}
