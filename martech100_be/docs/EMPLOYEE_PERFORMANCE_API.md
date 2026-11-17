# Employee performance API

All routes require the existing JWT. Prefix: `/api/v1/crm/employee-performance`.

| Method | Route | Purpose |
|---|---|---|
| GET | `/employees` | Employee metrics, database pagination and deterministic ordering |
| GET | `/ranking` | Same metrics ordered by observed human sends, explicit resolutions, then current workload |
| GET | `/summary` | Workspace totals; distinct handled conversations and weighted response averages |
| POST | `/conversations/:channel/:id/resolution` | Explicit resolution/reopen, body `{requestId:UUID,resolved:boolean}` |

Filters: `period=day|week|month|custom`, `from=YYYY-MM-DD`, `to=YYYY-MM-DD`, `timezone=Asia/Ho_Chi_Minh|UTC`, `channel=FACEBOOK|ZALO`, `employeeId`, `page`, `limit<=100`. Default is current calendar month in Asia/Ho_Chi_Minh. Weeks begin Monday. A custom end date is inclusive; returned UTC `toExclusive` is exclusive. Both custom dates are required; invalid dates, inverted ranges and ranges over 366 days are rejected. Channel omitted means ALL. Read channels separately when comparing channels: one linked customer can appear in each channel but is counted once in ALL.

## Metric definitions

| Field | Calculation |
|---|---|
| `assigned_customers` | Visible CRM profiles currently assigned to the employee, distinct per profile; this is a present-time workload snapshot, unaffected by date filter |
| `new_customers` | Visible CRM profiles created in the selected UTC interval and currently assigned to the employee. Includes cache imports/backfills; does not claim first-ever provider contact or acquisition by that employee |
| `waiting_conversations` | Current visible stored one-to-one conversations whose latest incoming timestamp is strictly later than any outgoing timestamp, unless the latest explicit resolution closes that incoming turn. Equal timestamps do not establish direction. This is an inbox workload snapshot, not employee authorship or a resolution inferred from unread/pin status |
| `sent_messages` | Distinct confirmed message attribution events in range, JWT actor preserved at send time, origin explicitly declared HUMAN. No assignment inference |
| `bot_messages`, `unknown_origin_messages` | Observed confirmed send events explicitly classified BOT/UNKNOWN; excluded from human performance and response averages |
| `handled_conversations` | Distinct channel/conversation pairs with an explicit RESOLVED event performed by the employee in range. Replies/read/pin/assignment do not prove resolution. Reopening does not erase proved work in the period. Workspace summary deduplicates the same conversation resolved by several employees |
| `response_samples` | Human confirmed replies with a stored incoming turn: earliest incoming after the preceding outgoing and strictly before this reply. Any preceding outgoing, including bot/unattributed messages, closes the previous turn. Tied outgoing timestamps are excluded as ambiguous |
| `average_response_seconds` | Sum of response delays / response_samples, weighted across employees for summary. Null without samples |
| `first_response_samples`, `first_response_seconds` | Same calculation restricted to replies with no earlier outgoing in the stored conversation. This is the first response in stored history, not guaranteed first-ever provider response. Field is the average first-response delay across eligible conversations, null without samples |
| `rank` | Position in the filtered ordered list, null without any observed human sends or explicit resolutions. Does not invent a historical KPI score |

Response includes sample totals and `coverage`: explicit observations only, stored history only, caller-declared HUMAN classification, current-assignment workload and explicit-resolution handling. Historical messages have no reliable employee/bot identity; zero observed sends/resolutions is not a claim of zero historical work. Bot classification relies on API clients correctly declaring origin; automated callers that omit it remain UNKNOWN and are excluded.

## Recording contract and limits

- Existing `POST /inbox/messages` and `POST /inbox/zalo/messages` accept optional `origin=HUMAN|BOT|UNKNOWN` in JSON/multipart. Omitted means UNKNOWN. Frontend must declare HUMAN on employee-initiated sends to populate human performance; Frontend was not modified here. No client-supplied actor ID is accepted.
- Recording occurs only after a genuine provider message ID is returned and the outgoing message exists in the source database. Group conversations are excluded from personal-customer statistics. A synthetic Facebook `local-*` ID is not confirmation. Zalo C1 request hashes include explicitly supplied origin, so a replay cannot change classification. Provider/account/message uniqueness deduplicates repeated confirmation and preserves the first recorded actor and organization scope.
- The primary confirmed message returned by these two routes is tracked. Voice, sticker, forwarding, multi-file actions, externally sent messages and the second Facebook caption Send API call are not yet attributable through this hook. They must not be presented as human totals. Attribution is not retrospectively inferred from existing Zalo send-attempts.
- Recording errors produce only `EMPLOYEE_SEND_ATTRIBUTION_NOT_RECORDED`; they never cause a real send retry or change an existing successful send result. There is no durable attribution outbox recovery yet, so database failure at recording can leave a coverage gap.
- Resolution creates an immutable audit event, no change to provider, unread flags or source messages. Same request is idempotent; reuse with another actor/body conflicts. Requires source access plus access to the linked CRM profile. No valid resolution was posted against live customer data during testing.

## Access and query behavior

Reuse CrmAccessService: workspace scope from current DB organization membership; members see their own metrics only. Admins see current organization members, limited to their allowed source accounts. Private workspace exposes its owner only. Linked profile workload requires access to every linked account; action statistics retain original authorship across reassignment but still require current source access. A former member/account that is no longer in the current allowed scope is excluded rather than exposing another workspace's private account.

SQL aggregates and ranks in MariaDB, with bound parameters, database LIMIT/OFFSET and existing source conversation/time indexes plus new scope/time/actor and conversation/kind event indexes. No per-employee query loop. First-response coverage is limited to stored source history; deleted/hidden/undone incoming Zalo content is excluded. Large production datasets and long ranges still require operational profiling; the local load test covers 5,000 messages and 500 profiles with EXPLAIN index verification.

## Migration and validation

Migration `20261012110000_employee_performance` only creates InnoDB `employee_performance_events`; no legacy/source table alteration, FK, reset or deletion. Online transactional backup: `D:/MCI/db-backups/martech100_performance_20261012/backup.sql`, restored and re-dumped with identical SHA256 before migration.

141 related tests passed across 14 suites, including isolated MariaDB multi-employee/channel/ACL/bot/assignment/empty-range/load fixtures and mock send attribution. TypeScript, scoped lint and local/Docker build pass. Existing whole-repository lint issues remain outside scope. Real sends and resolution writes were not exercised on real customer data.

Deployment verification: Docker healthy, one backend Node process, restart count 0, migrations 47/47. GET employees/ranking/summary returned 200 for ALL/FACEBOOK/ZALO; unauthenticated 401, foreign employee 403, invalid pagination/date 400. Live Zalo snapshot: 116 assigned profiles, 116 CRM profiles created this month (cache import, not new acquisition), 32 waiting conversations. Attribution table is empty: zero observed human/resolution events, null response averages/ranks. Zalo session states remain one CONNECTED/one DISCONNECTED; real SSE returned sync:status COMPLETED with completeHistory=false. All baseline CRM identity/assignment/contact/audit data and 2 credential hashes, 81 friends, 189 conversations and 2,427 message content hashes were preserved. Backup size 2,289,711 bytes, SHA256 71bfe73570e88d886f77efe873528704660a1d9000b62cf0389b7b96c71265a2.
