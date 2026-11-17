# Zalo Personal bulk messaging — backend contract

Base path: `/api/v1/zalo-personal/bulk-campaigns` (uses the configured API prefix).
Every route requires `Authorization: Bearer <JWT>` and a current `admin` role.
An administrator can access only their own linked accounts and campaigns. The
default account capacity is now six, configurable with `ZALO_PERSONAL_MAX_ACCOUNTS`.
The accounts are selected explicitly for each campaign and are immutable: one nick
or several (see "Multi-nick campaigns"). No automatic assignment, cross-nick
fallback, simulated lookup or simulated send is present in the production
implementation.

## Workflow and routes

| Method | Route             | Behavior                                                                                                                 |
| ------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/accounts`       | Existing linked-account list; use its `accountId`                                                                        |
| GET    | `/template`       | Download an actual XLSX import template                                                                                  |
| POST   | `/import`         | Validate and persist an entire file as a `DRAFT` (or `COMPLETED` if no message content); never sends                     |
| GET    | `/`               | Campaign list; `page` and `limit` (maximum 100)                                                                          |
| GET    | `/:id`            | Status, account, configuration, per-outcome counts, message counts, progress, `inFlight`, `lastEventId`, `workerEnabled` |
| GET    | `/:id/recipients` | Paginated customer results and each configured message checkpoint                                                        |
| POST   | `/:id/start`      | Start a draft using its originally selected account                                                                      |
| POST   | `/:id/pause`      | Stop at the next dispatch boundary                                                                                       |
| POST   | `/:id/resume`     | Explicitly resume a paused campaign from durable checkpoints                                                             |
| POST   | `/:id/cancel`     | Cancel remaining work and release the account; rejects while an operation is in flight                                   |
| GET    | `/:id/events`     | Authenticated SSE progress and replay                                                                                    |
| GET    | `/:id/export`     | Download a consistent XLSX snapshot of actual persisted results                                                          |

The selected account is reserved by a database unique index from activation until
completion/cancellation, including while paused. Other campaigns of that same account
wait in its queue (see "Scheduling and per-nick queues"). Other explicitly selected
accounts run independently. A paused
campaign can be cancelled after its current operation finishes; cancellation keeps
all audit records and provider confirmations.

## XLSX import

Send `multipart/form-data` with exactly these fields:

The request has one file, three required text fields, and optional `messageOrder`
and `intervalMs`. The route keeps `files: 1`, `fields: 5` and the 5 MB file cap.
Its Busboy `parts` threshold is derived as `files + fields + 1`: the installed
parser emits `partsLimit` when the count **reaches** that threshold, which
Multer rejects. Setting `parts: 6` therefore rejected the valid six-part form
with `Too many parts`, independently of file size. The extra threshold unit
does not permit another file or text field; their separate limits still apply.

| Field          | Type                           | Constraints                                                                                                                                                                      |
| -------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `file`         | XLSX file                      | One worksheet, maximum 5 MB compressed / 20 MB decompressed, 5,000 customers                                                                                                     |
| `requestId`    | UUID v4                        | Stable client-generated idempotency key for the import request                                                                                                                   |
| `accountId`    | UUID                           | One account from `/accounts`, belonging to the caller. Optional when `accountIds` is sent                                                                                        |
| `accountIds`   | UUID list                      | One or more accounts (repeat the field, or send a JSON array / comma-separated string); unique, at most 50, each owned by the caller. Merged with `accountId` when both are sent |
| `name`         | string                         | Nonblank, maximum 120 characters                                                                                                                                                 |
| `messageOrder` | JSON array encoded as a string | Optional legacy override: unique positive message numbers from the headers, in explicit execution order. Omit for automatic discovery of all messages.                           |
| `intervalMs`   | integer                        | Optional, default 15,000; range 10,000–3,600,000                                                                                                                                 |

Only the `SĐT` header is required, anywhere in the first row. Message headers
are recognized as `Tin nhắn 1` ... `Tin nhắn N` without a fixed message-count cap.
For example, files with 1, 2, 3, 10, or more message columns use the same parser;
columns do not have to be contiguous or physically sorted. Automatic execution
follows the numeric suffix (`1`, `2`, ..., `10`), not lexicographic header order.
Headers are accent/case/whitespace insensitive. Duplicate normalized phone or
message headers are rejected as ambiguous; unrelated customer columns are ignored.
The template provides `SĐT` and one example message column, not a column-count limit.

Additional worksheets, macros/embedded objects, external-link parts and malformed
or oversized ZIP archives remain rejected. Phone/message cells must be plain
values: formulas, hyperlinks and dates in those cells are not evaluated or sent.
There is no `.xls`/`.xlsm` fallback. Existing upload, row and per-message size
safeguards remain; XLSX itself allows at most 16,384 physical columns per sheet.

Phones accept Vietnamese mobile prefixes 03/05/07/08/09 in local, `84` or `+84`
form, with common punctuation. Numeric Excel cells with a stripped leading zero
are restored only when they unambiguously form a valid nine-digit local mobile
number. Store phones as text in Excel whenever possible. Rows whose phone is
unusable (`INVALID_PHONE`) and rows repeating an earlier normalized phone
(`DUPLICATE_PHONE`, the first occurrence is kept) are **skipped, not rejected**:
the import answers `skipped: {count, duplicates, invalid, rows[<=200]}` (original
row number, the raw text for invalid phones up to 40 characters, and
`keptRowNumber` for duplicates) and records the same report on the `IMPORTED`
event. The import fails (HTTP 400) only when no usable customer remains. Partially
formatted (rich text) cells are read as their plain text, runs joined in order.

Message cells are plain text (or a picture, see "Pictures in the workbook"), maximum 4,000 UTF-16 code units each. Their exact
content, spaces and line breaks are retained. Empty/whitespace-only configured
cells are skipped. A customer with no nonempty selected content is persisted as
`SKIPPED` / `NO_MESSAGE_CONTENT`, without lookup or send calls. Phone-only files
can therefore be imported and exported without fabricating a successful send.
If every customer is skipped, import records a `COMPLETED` campaign immediately,
without reserving an account or requiring the worker to be enabled.
For legacy callers that explicitly supply `messageOrder`, other message columns
are not sent. For `[3,1,2]`, each
customer receives their nonempty column 3, then 1, then 2. The worker completes a
customer's sequence before moving to the next input row; it stops that sequence
when a step is rejected or its outcome is uncertain.

Example single-nick import (fill in real values):

```sh
curl -X POST "$BASE/api/v1/zalo-personal/bulk-campaigns/import" \
  -H "Authorization: Bearer $TOKEN" \
  -F "file=@customers.xlsx" \
  -F "requestId=$REQUEST_UUID" \
  -F "accountId=$SELECTED_ACCOUNT_UUID" \
  -F 'name=Chăm sóc khách hàng' \
  -F 'intervalMs=15000'
```

The import returns `{campaign, deduplicated, skipped}`. Same `requestId` with a changed
payload/configuration is HTTP 409. Identical normalized recipients, selected
messages and message order on the same owned account resolve to the existing
campaign even with a new request ID, filename, sheet formatting or row ordering.
Name and pacing changes do not authorize resending identical campaign contents.
This deduplication lasts as long as the ledger is retained. A changed recipient
set/content/order is a distinct campaign; this is not a global suppression list
for every future message to a phone number.

## Multi-nick campaigns (lanes)

A campaign may be sent by one or many of the caller's nicks at once. Each selected
nick becomes a **lane** (`ZaloBulkLane`): its own lease, pacing (`nextActionAt`,
`nextLookupAt`), backoff, failure streak, status and worker task. The campaign
status is an aggregate of its lanes.

- **Distribution:** unique workable phones are dealt round-robin over the lanes in
  the order of `accountIds`, so lane sizes differ by at most one. A customer belongs
  to one lane for the whole campaign and receives `Tin 1 … N` from that nick only.
  A recipient is never reassigned to another nick, even when its nick fails or is
  restricted, so a block cannot be bypassed by switching accounts.
- **No duplicates inside a campaign:** `(campaignId, phone)` and
  `(campaignId, targetUserId)` are unique across all lanes. A new campaign may
  contact the same phone again.
- **Safety per nick:** every limit is evaluated per account: at most 8 sends per
  rolling 60 s (counted over all campaigns of that nick), a gap of
  `max(2.5 s, 25 % interval)` between messages to one customer, 6.5 s between
  lookups, backoff 30 s → 600 s and a 5-customer failure breaker. Account-wide
  failures (authentication, protection/captcha, offline, rate limit) pause **only
  that lane** with a `pauseReason`; the other lanes keep running. Parallelism is
  bounded by `BULK_MAX_CONCURRENT_LANES` (16) per process.
- **One nick, one running campaign:** a nick is reserved (`activeAccountId` unique)
  from activation until its lane completes or is cancelled, including while paused.
  Starting while a selected nick is busy queues that lane behind the running one.
- **Controls are campaign-wide:** `start` starts every lane; `pause` pauses all
  running lanes; `resume` resumes the paused lanes (re-checking each nick's
  connection); `cancel` cancels the remaining work of every lane. A lane that
  already finished is not touched.
- **Summary:** `GET /:id` keeps the campaign-level fields (`counts`,
  `messageCounts`, `progress`, `status`, `inFlight`; `backoffLevel` and
  `failureStreak` are maxima over lanes) and adds `accountIds` and `lanes[]`:
  `{id, accountId, accountName, status, pauseReason, lastErrorCode, backoffLevel,
failureStreak, nextActionAt, inFlight, total, counts, messageCounts,
progress{processed, remaining, percent, sentMessages}}`. The export gains a
  "Nick gửi" column.
- **Events:** every durable event of a lane carries `laneId` and `accountId`. New
  kinds: `LANE_RUNNING`, `LANE_PAUSED` (with `reason`) and `LANE_COMPLETED`. The
  campaign emits `RUNNING`, `PAUSED`, `COMPLETED` and `CANCELLED` as aggregate
  transitions. `IMPORTED` lists the lanes and the skipped-row report.
- **Idempotency:** the same `requestId` replays the original campaign only when
  the account set is identical; a different set is HTTP 409.
- **Legacy campaigns:** migration `20261025100000_zalo_bulk_lanes` backfills one
  lane per existing campaign (lane id = campaign id) and assigns every recipient to
  it, preserving all state, checkpoints and the account reservation.

## Scheduling and per-nick queues

A nick can own any number of campaigns (up to 100 unfinished per administrator).
Each campaign can be sent immediately or scheduled; the Backend scheduler starts a
scheduled campaign at its time whether or not a browser or the administrator's
computer is open, and picks the schedule up again after a Backend restart.

| Method | Route             | Behavior                                                                                           |
| ------ | ----------------- | -------------------------------------------------------------------------------------------------- |
| POST   | `/import`         | Optional field `scheduledAt` creates the campaign directly as `SCHEDULED`                          |
| POST   | `/:id/schedule`   | `{scheduledAt}`: schedule a `DRAFT` campaign, or change the time of a `SCHEDULED` one (idempotent) |
| POST   | `/:id/unschedule` | Cancel the schedule: `SCHEDULED` back to `DRAFT`, keeping everything uploaded                      |
| POST   | `/:id/start`      | Send now (also overrides a schedule); a lane whose nick is busy is queued                          |
| POST   | `/:id/pause`      | Also valid for `SCHEDULED`: holds the schedule without holding the nick                            |
| POST   | `/:id/resume`     | Returns a held scheduled campaign to `SCHEDULED` on its original time; resumes paused lanes        |
| POST   | `/:id/cancel`     | Also valid for `SCHEDULED`; frees the nick's queue                                                 |
| GET    | `/queue`          | Per nick: the running campaign and the ordered waiting campaigns                                   |
| GET    | `/:id/source`     | Download the original uploaded workbook (kept in `zalo_bulk_sources`)                              |

**Time zone.** `scheduledAt` is a string. Without an offset (`2026-12-25T09:00` or
`2026-12-25 09:00:30`) it is read as `Asia/Ho_Chi_Minh` (UTC+07:00, no daylight
saving); with `Z` or an offset (`+07:00`, `-0500`) it is converted to the same
instant. It is stored in UTC (`DATETIME(3)`, database and connection time zone must be
UTC) and returned as `scheduledAt` (UTC ISO 8601), `scheduledAtLocal`
(`2026-12-25T09:00:00+07:00`) and `timezone`. It must be at least one second in the
future and at most 366 days away, otherwise HTTP 400 `BULK_INVALID_SCHEDULE`. The
worker must be enabled, otherwise HTTP 503 `BULK_WORKER_DISABLED`.

**Lifecycle.** `DRAFT` → `SCHEDULED` → `RUNNING` → `COMPLETED`. Each lane (one per
selected nick) is scheduled and activated independently, so a multi-nick campaign
starts on the nicks that are free and the others join as soon as their nick is free.
A campaign is `RUNNING` while any lane runs, `SCHEDULED` while only waiting lanes
remain, `PAUSED` if a lane is paused and none runs.

**Queue per nick.** A nick runs one campaign at a time (`activeAccountId` unique,
held from activation until completion/cancellation, including while paused). When a
campaign's time arrives and its nick is busy, the lane waits in that nick's queue,
ordered by `scheduledAt`, then creation time, then lane position, and starts within
about a second after the nick is released. Nicks never block each other: different
nicks run in parallel. `start` on a busy nick no longer answers 409; the lane is queued
with `scheduledAt = now` and a `LANE_QUEUED` event. Lane summaries carry
`scheduledAt` and, while waiting, `queue: {position, blockedBy: {campaignId, name}}`.
A nick whose connection is not `CONNECTED` is skipped until it reconnects; a missed
time (Backend down, nick offline, nick busy) runs late rather than being dropped, and
`LANE_RUNNING` reports `delayMs`.

**Scheduler and safety.** The worker tick (1 s) calls the scheduler, which reads the
database clock and promotes at most one due lane per nick per pass. Activation is a
conditional update guarded by the unique nick reservation, so several Backend
processes, retries or double clicks activate a lane exactly once and never put two
campaigns on one nick. Everything after activation is the unchanged send path: durable
`SENDING` checkpoints, leases, text and picture sending, per-nick pacing
(8 messages/60 s), backoff, per-customer error isolation and the failure breaker.
Pausing a running lane keeps its checkpoints; resuming never repeats a confirmed
message. Events: `SCHEDULED` (with `previousScheduledAt`), `SCHEDULE_CANCELLED`,
`LANE_QUEUED` and, on a scheduled start, `LANE_RUNNING`/`RUNNING` with
`scheduled: true`.

**Storage.** Campaign, customers, messages, pictures (`zalo_bulk_assets`), the original
workbook (`zalo_bulk_sources`), selected nicks (lanes) and schedule are all persisted in
MariaDB; nothing depends on browser state. Migration
`20261028100000_zalo_bulk_schedule` adds `scheduled_at` and `schedule_timezone` to
campaigns, `scheduled_at` and two indexes to lanes, and `zalo_bulk_sources`.

## Pictures in the workbook

A message cell may hold text **or a picture**. The importer reads both and keeps
the column order of `Tin nhắn 1 … N` per customer; blank cells are skipped, so a
customer receives only the messages the row actually contains, text and photos
interleaved exactly as the columns run.

Supported picture sources (all detected automatically, no extra field):

- **Picture in Cell** (Excel "Place in Cell", rich value `_localImage`): resolved
  through `xl/metadata.xml` → `xl/richData/*` → `xl/media/*`, so the customer's own
  cell decides which picture it gets even when many cells share one picture.
- **Cell image formula** written by WPS Office (`DISPIMG("ID_…",1)` with
  `xl/cellimages.xml`).
- **Floating pictures** (Insert > Picture, `xl/drawings`): mapped to the cell that
  holds the picture's top-left corner. Several pictures in one cell are ordered
  left-to-right then top-to-bottom. Text in the same cell is sent before its pictures.

Rules and limits:

- Only JPEG, PNG, GIF and WebP are accepted; the format is verified from the file
  signature and dimensions (no SVG/EMF/BMP). One picture is at most 5 MB, a file at
  most 5,000 distinct pictures; the existing 5 MB upload and 20 MB decompression
  caps still apply.
- **An unusable picture never rejects the workbook.** A picture in a used cell that
  is not a real JPEG/PNG/GIF/WebP, is unreadable, is larger than 5 MB, or exceeds
  the distinct-picture cap is dropped on its own: that one message is not created,
  the customer's remaining messages are renumbered and sent, and a customer left
  with nothing is imported as `SKIPPED` / `NO_MESSAGE_CONTENT`. The import answers
  `imageWarnings: [{rowNumber, cell, sourceColumn, reason}]` (first 200; `reason` is
  `UNSUPPORTED_IMAGE`, `IMAGE_TOO_LARGE` or `TOO_MANY_IMAGES`), also recorded on the
  `IMPORTED` event and replayed on an idempotent retry.
- Pictures over the phone column, the header row, columns outside the message
  order, or in skipped (invalid/duplicate) rows are ignored and not stored. The
  import answers `images: {unique, references, ignored, failed}` (also recorded on
  the `IMPORTED` event): distinct pictures stored, picture messages created,
  pictures ignored, pictures dropped with a warning.
- **Storage:** every distinct picture is stored once per owner in
  `zalo_bulk_assets`, addressed by SHA-256 (`UNIQUE(user_id, sha256)`), regardless of
  how many customers, columns or campaigns use it. Messages reference it through
  `assetId`; list and result queries never read the bytes. Pictures are inserted in
  batches of at most 4 MB, so the default `max_allowed_packet` (16 MB) is enough.
  The worker keeps up to 24 MB of recently used pictures in memory and re-reads the
  rest from the database.
- **Fingerprint:** text-only workbooks keep the exact legacy fingerprint. A picture
  contributes its SHA-256, so changing a picture is a different campaign while
  re-pasting identical bytes is not.

Per-message results: each message has `kind` (`TEXT` | `IMAGE`), `assetId`, and its
own `status` (`PENDING`, `SENDING`, `SENT`, `REJECTED`, `UNKNOWN`, `SKIPPED`), provider message
ID and error codes. For a picture `content` is the label `[Ảnh] image-<sha12>.<ext>`.
Events `MESSAGE_SENDING`, `MESSAGE_SENT` and `MESSAGE_RESULT` carry `kind`. The
summary adds `imageCounts` (picture messages by status) and `progress.sentImages`,
both campaign-wide and per lane. The export lists the picture label, status and
provider ID in the same columns as text messages.

`GET /:id/assets/:assetId` returns the stored picture (admin, owner, and only an
asset used by that campaign; otherwise HTTP 404) with `Content-Disposition: inline`,
`X-Content-Type-Options: nosniff`, a sandboxing `Content-Security-Policy` and
`Cache-Control: private, max-age=86400, immutable`.

Sending behaves exactly like text, per nick/lane: a durable `SENDING` checkpoint
before the upload, the same pacing and the 8 messages/60 s account window (a picture
counts as one message), the existing same-customer gap, and a 60 s outcome timeout
instead of 30 s. A picture whose outcome is uncertain is `UNKNOWN`, ends only that
customer and is never uploaded twice. A picture that fails for one customer
(`REJECTED`/`UNKNOWN`) ends that customer and the campaign continues. A stored
picture that has gone missing is never sent: that message becomes `SKIPPED` with
`IMAGE_ASSET_MISSING` (a `MESSAGE_RESULT` event with `status: "SKIPPED"`), Zalo is
not called, and the customer still receives their remaining messages; a customer
whose only message was that picture finishes as `SKIPPED`.

## Customer outcomes and evidence

| Customer status          | Meaning                                                                                             |
| ------------------------ | --------------------------------------------------------------------------------------------------- |
| `PENDING` / `PROCESSING` | Not yet a final outcome                                                                             |
| `SUCCESS`                | Every configured nonempty step has a real provider message ID                                       |
| `NOT_FOUND`              | The phone lookup returned no user; this is not a claim that the phone can never have a Zalo account |
| `CANNOT_MESSAGE`         | Zalo explicitly refused messaging to this recipient (e.g. its cannot-receive response)              |
| `UNKNOWN_ERROR`          | A lookup/send failed or send acceptance cannot be established                                       |
| `CANCELLED`              | Remaining customer work was explicitly cancelled                                                    |
| `SKIPPED`                | No nonempty message content; no lookup/send attempted                                               |

Message checkpoints are `PENDING`, `SENDING`, `SENT`, `REJECTED`, `UNKNOWN`, or
`SKIPPED`. `position` is the zero-based sequence position after blank cells are
removed; `sourceColumn` is the positive `N` from the `Tin nhắn N` header.
Results retain the content, attempted/confirmed timestamps, real provider message
ID and sanitized error/provider codes. A customer can fail after earlier messages
were accepted; those earlier confirmations remain visible and are not repeated.
“Thành công” means provider acceptance, **not** delivery, read receipt or a promise
that the recipient will see a message.

The XLSX export includes original row/phone, resolved UID/name, Vietnamese outcome,
error codes, completion time and the configured steps in actual execution order,
including their source columns, exact text, status and provider IDs. Formula-looking
text is written as a literal string. Exports use a repeatable-read database snapshot
and private/no-store cache headers.

Export columns grow with the longest actual customer sequence. If a wide result
would exceed XLSX's 16,384-column limit, the customer sheet remains and additional
message sheets store one message per row in execution order, splitting again at
XLSX's physical row limit. No message is silently cut off at three or any other
application-defined count.

The existing `ZaloBulkMessage` child records already store an arbitrary sequence;
no schema migration or rewrite of old campaigns is required. Old `messageOrder`,
checkpoint positions, provider IDs and fingerprints remain unchanged. Importing
the same old workbook with automatic discovery produces the same fingerprint as
an explicit matching order. Legacy clients may still send their explicit order;
the current FE omits it so all detected message columns are included.

## Pause, restart and protection behavior

Each lookup or text send is a separate paced operation. The minimum interval is
an application safeguard, not a documented Zalo quota. Interactive and bulk sends
share the existing connector budget of 10 sends/minute/session; lookups now also
share a 10 lookups/minute/session application budget. Provider restrictions always
take precedence. No CAPTCHA solver, protection bypass, proxy rotation, account
switching or friend-request automation is added.

Rate-limit, authentication/protection responses and unknown send outcomes pause
the campaign. The API reports `pauseReason`; it never automatically resumes a
protected campaign. Known **local pre-dispatch** quota/offline errors leave the
message pending for a later explicit resume. Unknown errors/timeouts after dispatch
mark that customer's outcome uncertain and skip their remaining steps. Resuming
continues with the next eligible customer, not the uncertain send. For a lookup
protection response before any send, that customer is retained for explicit retry.

Database leases use database time and a 120-second lease. A durable `SENDING`
checkpoint is committed before external I/O. Calls have a 30-second outcome
timeout; this timeout does not imply that the upstream operation was cancelled.
After process loss/lease expiry, an abandoned checkpoint becomes `UNKNOWN`, its
remaining sequence is skipped, and the campaign pauses. Fencing prevents a late
worker response from advancing the recovered job. Confirmed-send database writes
can be retried idempotently without another provider call. If all persistence
attempts/process recovery lose the confirmation, the conservative result is
unknown, never guessed success.

Zalo does not provide the adapter a transactional idempotency key for text sends.
Exactly-once delivery cannot be guaranteed across the external-send/database-commit
boundary. This implementation prioritizes **no automatic duplicate sends**, at the
cost of explicitly reporting uncertain outcomes for manual inspection.

Pause returns promptly. An operation already past its committed dispatch boundary
may finish; `inFlight` indicates that outstanding lease. Resume/cancel reject while
it remains active. Expired paused leases are recovered by the worker. Completion
means all customer work is terminal; inspect outcome counts for actual success.

## Realtime contract

Use a fetch-based SSE client that sends the bearer header (native browser
`EventSource` cannot set that header). No access tokens are accepted in query strings.
On a fresh stream the server emits a `snapshot`, with current counts/progress and
an event ID, then incremental events. Reconnect using `Last-Event-ID` or `?after=<id>`;
`?after=0` explicitly replays the full campaign history. Event IDs are decimal strings.
Heartbeat events carry no event ID. Polling interval is one second, replay batches
are 100 events, and the per-process/user connection cap is three.

Durable event kinds: `IMPORTED`, `RUNNING`, `PAUSED`, `LOOKUP_STARTED`,
`RECIPIENT_RESOLVED`, `MESSAGE_SENDING`, `MESSAGE_SENT`, `RECIPIENT_RESULT`,
`COMPLETED`, `CANCELLED`. Apply each event ID once or refresh `GET /:id` to reconcile.
No phone/message body/session secret is included in progress events. Their database
log survives client reconnects and process restarts; long-lived streams recheck the
administrator role. JWT validation and ownership checks protect stream creation.

## Activation and operations — not executed against the application database

This change includes the additive migrations
`20261021100000_add_zalo_bulk_messaging`, `20261025100000_zalo_bulk_lanes`,
`20261027100000_zalo_bulk_images` and `20261028100000_zalo_bulk_schedule`. No application-database migration,
production deployment or real-customer bulk send was performed as part of development.

For a later controlled release, use the repository's normal migration/release
procedure and Node version from `.nvmrc`. Generate Prisma Client after installing
dependencies. Enable `ZALO_PERSONAL_CONNECTOR_ENABLED=true` and link the intended
accounts through the existing integration. `ZALO_BULK_WORKER_ENABLED` defaults to
`true`: the worker starts automatically once the bulk migrations are applied (the
backend re-checks the schema every 30 seconds, so no restart is needed after
`prisma migrate deploy`) and only sends campaigns an admin explicitly started.
Set it to `false` to disable sending; start/resume then return HTTP 503. Import
and result endpoints never depend on the worker, but they require the migrations:
until they are applied the bulk endpoints answer HTTP 503 `BULK_SCHEMA_OUTDATED`
with the exact remediation instead of an opaque 500, and the backend still boots.

A source nick in `RECONNECTING` is never treated as offline: the relogin is
waited out, and a row that still cannot dispatch is retried with backoff
rather than failed. `ZALO_RECONNECTING` is not in the adapter's offline code
list. See section 8 of `ZALO_MESSAGING_API.md`. Import and
result endpoints require the migration even while the worker is disabled.

The existing zca-js session manager owns sessions **in process**. Run one designated
Zalo session/worker process with the worker flag enabled; do not enable competing
replicas that log in to the same personal accounts. Database leases prevent duplicate
dispatch, but do not distribute or share upstream sessions between replicas. Other
API replicas must keep the worker disabled; account/session and bulk start/resume
routes must be routed to their owning process. Provisioning a distributed session broker is outside
this change. Worker parallelism is bounded at six independent, explicitly selected
accounts/lanes per process (`BULK_MAX_CONCURRENT_LANES`, 16); each account remains
sequential. With many lanes keep the Prisma connection pool at least `lanes + 8`
(for example `connection_limit=30` in `DATABASE_URL`).

Monitor campaign `pauseReason`, real per-step provider IDs, `inFlight`, SSE events
and the sanitized worker error log. Do not delete the send ledger to clear a
provider restriction; deleting it also discards deduplication evidence. Keep the
four bulk tables in normal encrypted database backups and apply the application's
PII access/retention policy. The uploaded binary itself is never persisted.

## Verification

Unit/HTTP tests run without Zalo network access. Integration tests substitute only
upstream Zalo I/O and use actual MariaDB transactions, unique constraints, checkpoints
and event records. They require a separate, pre-provisioned local database ending
in `_test` via `ZALO_BULK_TEST_DATABASE_URL`; application ports 3306/3308 and the
application `DATABASE_URL` are explicitly refused. The test cleans only its own
UUID-scoped records; it never migrates, truncates or resets the supplied database.

```powershell
$env:ZALO_BULK_TEST_DATABASE_URL='mysql://test_user:test_password@127.0.0.1:<test-port>/martech100_bulk_test'
npm test -- --runInBand --testPathPattern=zalo-bulk
npm run build
```

Covered cases include import races/payload mismatch, exact send order, no automatic
start, account reservation, competing workers, pause during dispatch, crash recovery,
stale worker fencing, acknowledgement persistence failure, four result types,
protection/offline behavior, duplicate resolved UIDs, owner isolation, role enforcement,
multipart limits, archive expansion limits, export literal text and durable SSE replay.
Real sending through the already-linked accounts still needs a controlled acceptance
test using administrator-designated recipients before enabling production campaigns.

Implementation references: [zca-js findUser](https://zca-js.tdung.com/vi/apis/findUser),
[zca-js source](https://github.com/RFS-ADRENO/zca-js),
[ExcelJS](https://github.com/exceljs/exceljs). The runtime uses the repository's pinned
zca-js 2.2.0; lookup code 216/no data is confirmed in the installed library. Provider
codes not explicitly recognized are preserved as unknown errors, not assumed success.
