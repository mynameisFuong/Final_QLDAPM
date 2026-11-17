# Zalo friends and journal

All routes below use `/api/v1/integrations/zalo-personal` and the existing JWT
guard. Account ownership is enforced using the authenticated user ID, including
list sources, tags, sync status and Journal context. Organisation membership does
not grant access to another user's personal address book. The five-account
default remains unchanged.

| Method / route | Input | Response |
| --- | --- | --- |
| GET `/friends` | `accountId=UUID\|ALL`, `search`, `page=1`, `limit=25` (max 100) | `{items, total, page, limit}` |
| GET `/friends/:id` | Local friend UUID | `ZaloFriendResponseDto` |
| POST `/friends/sync` | `{accountId?: UUID\|"ALL"}` | HTTP 202 `{runId, status:"QUEUED", accountIds}` |
| GET `/friends/sync-status` | `accountId=UUID\|ALL` | `{accounts: ZaloFriendSyncResponseDto[]}` |
| PATCH `/friends/:id/tags` | `{tags: string[]}` (unique IDs) | Updated friend and sources |
| GET `/journal` | Account scope | Journal result with capabilities |
| GET `/journal/users/:id/posts` | Account scope and provider user ID | Journal result with capabilities |
| GET `/journal/posts/:id/media` | Account scope and provider post ID | Journal result with capabilities |

Omitted account scope means ALL linked accounts owned by the caller. Sync reports
offline linked accounts as errors and continues with the others. No login or
session restoration is triggered. Repeated/overlapping sync or account cooldown
returns 409; invalid input 400; unknown or inaccessible resource 404; missing JWT
401. Sync-status describes the latest run for each account (match its `runId` to
the accepted request); it is not a historical job log.

Each item contains `id, accountId, zaloUserId, name, avatar, profile, lastSeenAt,
syncedAt, sources`. `sources` lists `{friendId, accountId, accountName, tags}` for
the same Zalo UID across the caller's accounts. `total` counts account/friend
relationships; the frontend may group by `zaloUserId` while retaining sources.
Names and phone numbers are never identity keys. `lastSeenAt` means observed in
a sync page, not online activity. Profiles are snapshots of allowlisted fields
returned by Zalo, not a promise that all fields are accessible or populated.

Friends reuse the `ZaloTag` CRM catalog (`/api/v1/inbox/zalo/tags`); assignment is
many-to-many and must use tags belonging to that friend's source account. Friend
tags are separate from conversation tags. Sync does not create conversations,
messages or Facebook CRM customers and does not modify Inbox tags. Same-owner
QR reconnect reparents friends, tag links and latest sync state along with the
existing account data; cross-owner reparenting is rejected.

## Manual sync contract

`getAllFriends(200, page)` starts at page 1 and continues until an empty page,
including after a short page because the upstream server can cap page size.
There is one batch and one upstream request at a time per backend process;
accounts run sequentially. Shared database leases fence the same account across
processes. Requests are spaced at least 500 ms apart; accounts have a 60-second
manual-trigger cooldown. A request times out after 15 seconds. Only completed
ECONNRESET/ETIMEDOUT/EAI_AGAIN failures retry (maximum three attempts, exponential
1/2-second backoff); authentication/quota/privacy errors do not retry.

An account has a three-minute budget and a 1,000-page safety bound. Non-advancing
pages, timeout, invalid responses or failures produce PARTIAL if any rows were
committed, otherwise ERROR. SUCCESS requires reaching the empty final page.
NEVER_SYNCED, QUEUED and RUNNING are distinct statuses. Progress counts unique
committed contacts and completed nonempty pages; provider total is unknown, so
no percentage is fabricated. `lastSuccessAt` survives later failures.

Every page is committed transactionally with an account/run ownership fence.
Upserts use `(accountId, zaloUserId)`. No prior friend is deleted even on a
successful refresh; disappearance is not interpreted as unfriend/deletion.
`syncedAt`/`lastSeenAt` expose stale observations for the frontend.

zca-js does not expose cancellation for this call. A timed-out request keeps the
process gate until it settles, retains the account's DB lease, and cannot commit
late results. Other accounts can report UPSTREAM_BUSY in that case. Following a
process crash, expired QUEUED/RUNNING leases display SYNC_INTERRUPTED; the user
can retry manually after lease expiry. There is no polling cron or boot sync.

## Journal

Only `UnsupportedJournalProvider` is registered. All three capabilities are false
and all routes return `status: "UNSUPPORTED"` with
`reason: "NO_VERIFIED_AUTHORIZED_JOURNAL_API"`. They make no upstream calls and
return no fabricated posts/media. The provider contract also distinguishes
EMPTY, ERROR and AVAILABLE for future verified and appropriately authorized APIs.
No Journal tables, scraping or private endpoint discovery are implemented.

## Database rollout

The additive migration `20261008160000_zalo_friends` creates `zalo_friends`,
`zalo_friend_tags` and `zalo_friend_syncs` only. It has not been applied to the
existing database. Verify target environment, take and verify a recoverable
backup, review all pending migrations, then schedule `npx prisma migrate deploy`
before deploying/restarting this code. Generate the Prisma client and build in
the release environment. Do not use reset/seed to roll out this feature.

Validation uses mocked Zalo and Prisma boundaries. No live Zalo login, API call,
database integration test or migration is part of that verification.
