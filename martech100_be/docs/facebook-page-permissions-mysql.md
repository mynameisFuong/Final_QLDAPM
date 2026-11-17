# Facebook Page permissions: MySQL port report

Branch: `feature/facebook-page-permissions-mysql`; base: `9cb707d`.
Reference only: `backup/facebook-oauth-postgres-wip`. No merge or cherry-pick performed.

## 1. MySQL architecture discovered

Provider and migration lock: `mysql`. Main uses VARCHAR(36) UUID identifiers, inline enums and MySQL migrations `20260930082810_init` and `20260930141823_oauth_and_token_encryption`.
Existing FacebookToken is a single account/token projection per MARTECH user; FacebookPage stores owner-specific Pages used by CRM. FacebookOAuthState already exists. Main has global JWT protection, role-based API authorization and AdminJS, plus AES-256-GCM token encryption with TOKEN_ENCRYPTION_KEY (32-byte hex key).
No remote DB connection or production engine/version verification was performed.

## 2. Backup logic reused

Selectively adapted OAuth random/hash state flow, normalized account/Page synchronization, PageAccessService, PagePermissionService, admin approval/rejection, /me/pages, credential resolution, sanitized callback errors, Graph pagination and tests. No PostgreSQL schema/migration was copied. No dependency was added.

## 3. Conflicts resolved

- OAuth state: reuse existing state column to store a hash; conditional delete with count check atomically consumes it. No second state table or schema alteration.
- Encryption: reuse main's service/key/hex format; add v1 prefix for new writes and strict backward-compatible reading of historical ciphertext.
- Pages: preserve owner-specific FacebookPage and CRM relations. FacebookPageResource is the canonical logical Page shared by multiple accounts, not a replacement or rename of legacy records.
- OAuth controller: retire old FbOAuthController registration/implementation; the new controller owns the only callback. Keep GET authorize alias and legacy DTO path. The global JWT guard and @Public callback remain authoritative.
- Legacy compatibility: new OAuth also writes encrypted legacy projections; status/refresh and CRM retain their data contract. The legacy token represents the latest connected account.
- MySQL races: generated nullable pending_guard with a unique index; conditional review updates and permission upsert in a transaction. MySQL upsert/deadlock conflicts during OAuth persistence retry at most three times without repeating Meta calls or state consumption.
- In-flight plaintext OAuth states from the old release must restart; old callback JSON clients must adopt the configured frontend redirect contract.

## 4. Final database models

| Model | Role / constraint |
| --- | --- |
| FacebookConnection | User/account connection; unique userId + facebookUserId; encrypted user token |
| FacebookPageResource | Canonical logical FacebookPage; unique facebookPageId |
| FacebookPageConnection | Account/Page association; unique pageId + connectionId; encrypted Page token |
| PageAccessRequest | Request history, reviewer/times, PENDING -> APPROVED or REJECTED |
| UserPagePermission | Five action flags; unique userId + pageId; default deny |
| FacebookOAuthState | Existing table/columns; SHA-256 state hash, user and expiration; atomic consumption |
| FacebookToken / FacebookPage | Existing legacy projections and CRM relationships preserved |

## 5. New migration

`prisma/migrations/20261001090000_facebook_page_permissions_mysql/migration.sql`

Five new InnoDB tables, inline ENUM, VARCHAR(36), DATETIME(3), TEXT and foreign keys. No existing table/column drops, renames or data updates. Existing migrations and migration lock are unchanged.

For PENDING, generated pending_guard is 1; otherwise NULL. Unique (user_id, page_id, pending_guard) enforces one pending request even under concurrent writes. Multiple approved/rejected history rows remain possible. This is native MySQL generated-column syntax, not a partial index. Target MySQL 8.0; see [MySQL generated-column documentation](https://dev.mysql.com/doc/refman/8.0/en/create-table-generated-columns.html).

Static review compared the complete SQL to a Prisma MySQL datamodel-to-datamodel diff, allowing only explicit InnoDB and generated-expression clauses. No database URL was contacted. Prisma 5 cannot fully describe generated expressions: preserve the custom SQL in future migrations; never replace it with an ordinary nullable field or use db push to recreate it.

## 6. Endpoints

All paths below use prefix `/api/v1`.

| Method | Endpoint | Auth | Purpose |
| --- | --- | --- | --- |
| POST | /facebook/oauth/start | JWT | authorizationUrl |
| GET | /facebook/oauth/authorize | JWT | Legacy alias: url + state |
| GET | /facebook/oauth/callback | Public, one-time state | Exchange, sync, frontend redirect |
| GET | /facebook/available-pages | JWT | Own connected Page metadata |
| POST | /facebook/page-access/request | JWT | Request Page access |
| GET | /facebook/page-access/my-requests | JWT | Own history |
| GET | /admin/page-access/requests | JWT + existing admin role | Filtered/paginated requests |
| POST | /admin/page-access/:id/approve | JWT + existing admin role | Transactional approval/upsert |
| POST | /admin/page-access/:id/reject | JWT + existing admin role | Reject PENDING |
| GET | /me/pages | JWT | Approved Pages and flags |

Legacy token connect/status/refresh endpoints remain available. No new administration/authentication system was introduced.

## 7. OAuth flow

MARTECH JWT -> random state/hash -> Meta login -> public callback -> atomic state consumption -> code exchange -> long-lived token -> profile/paginated Pages -> transactional normalized and legacy upserts -> fixed frontend redirect. Consent denial also consumes the state. Redirects contain only fixed status/error codes; scopes and both redirect URIs are configured centrally.

## 8. Token security

Connection and legacy tables store encrypted credentials. Main's TokenEncryptionService remains the only crypto implementation, with randomized IV, authenticated encryption, strict key/encoding/version validation and backward-compatible historical decrypt. Controllers never decrypt. FacebookTokenService resolves new credentials. New APIs never use ENV fallback; the compatibility resolver requires Page permission first and explicit FB_LEGACY_TOKEN_FALLBACK_ENABLED. Malformed/plaintext database credentials fail closed. Raw Graph errors and query-string secrets are excluded from logs/error projections; reverse proxies must also avoid logging callback query strings.

## 9. Permission flow

Authenticate -> PagePermissionService -> FacebookTokenService -> Meta API.

VIEW_PAGE/canView, CREATE_POST/canCreatePost, REPLY_COMMENT/canReplyComment, REPLY_MESSAGE/canReplyMessage, VIEW_ANALYTICS/canViewAnalytics. No row or false flag denies access. Actual posting/inbox/reply/analytics endpoints remain outside this foundation task.

## 10. Files changed

- `.env.example`
- `README.md`
- `docker-compose.yml`
- `docs/facebook-page-permissions-mysql.md`
- `package.json`
- `prisma/migrations/20261001090000_facebook_page_permissions_mysql/migration.sql`
- `prisma/schema.prisma`
- `src/common/crypto/token-encryption.service.spec.ts`
- `src/common/crypto/token-encryption.service.ts`
- `src/common/filters/http-exception.filter.ts`
- `src/config/configuration.ts`
- `src/config/env.validation.spec.ts`
- `src/config/env.validation.ts`
- `src/main.ts`
- `src/modules/facebook/admin-page-access.controller.ts`
- `src/modules/facebook/dto/admin-page-access.dto.ts`
- `src/modules/facebook/dto/page-access-request.dto.ts`
- `src/modules/facebook/facebook-oauth.service.spec.ts`
- `src/modules/facebook/facebook-oauth.service.ts`
- `src/modules/facebook/facebook-token.service.spec.ts`
- `src/modules/facebook/facebook-token.service.ts`
- `src/modules/facebook/facebook.controller.spec.ts`
- `src/modules/facebook/facebook.controller.ts`
- `src/modules/facebook/facebook.module.ts`
- `src/modules/facebook/me-pages.controller.ts`
- `src/modules/facebook/page-access.service.spec.ts`
- `src/modules/facebook/page-access.service.ts`
- `src/modules/facebook/page-permission.service.spec.ts`
- `src/modules/facebook/page-permission.service.ts`
- `src/modules/fb-graph/fb-graph.exceptions.ts`
- `src/modules/fb-graph/fb-graph.service.spec.ts`
- `src/modules/fb-graph/fb-graph.service.ts`
- `src/modules/fb-token/dto/oauth-callback-query.dto.ts`
- `src/modules/fb-token/fb-oauth.controller.ts` (retired; callback moved to FacebookController)
- `src/modules/fb-token/fb-token.module.ts`
- `src/modules/fb-token/fb-token.service.ts`

## 11. Verification

| Check | Result |
| --- | --- |
| Prisma format | PASS |
| Prisma validate | PASS, isolated subprocess dummy MySQL URL, no connection |
| Prisma generate | PASS, local generated client only |
| Migration static review | PASS; full SQL agrees with offline MySQL schema diff plus documented generated-column/InnoDB clauses |
| Existing migrations | Unchanged compared with HEAD, including migration_lock.toml |
| Lint, all changed TypeScript files | PASS |
| Lint, full repository | FAIL: 508 existing Prettier errors in 13 unchanged main files; no unrelated formatting performed |
| Type-check | PASS: tsc --noEmit |
| Tests | PASS: 52 tests, 8 suites; includes actual JWT strategy/global guard with mocked DB and service race/error cases |
| Build | PASS: nest build |
| git diff --check | PASS |
| Live MySQL/Meta integration | Not run; requires separate DEV/environment configuration |

Installed the dependencies already declared by main because node_modules lacked passport-local; no package dependency or lockfile change. Package description was corrected to MySQL. Local verification ran on Node 24.18.0; the repository pins 22.22.2, which is not installed locally. Recheck in the pinned deployment runtime before release.

## 12. Remaining blockers

- CODE COMPLETED: requested OAuth/Page approval/permission foundation port is implemented.
- REQUIRES META CONFIGURATION: App ID/secret, exact callback URI, app mode/test users and scope configuration.
- REQUIRES META APP REVIEW: account/application-specific permission approvals are not assumed and cannot be completed from repository code.
- REQUIRES ENVIRONMENT CONFIGURATION: real DEV MySQL 8.0 connection, existing encryption key, JWT/admin secrets, CORS/frontend/backend URIs and pinned Node version.
- NOT IMPLEMENTED: no in-scope feature deferred. Live database concurrency/DDL and real Meta end-to-end verification remain to be executed on DEV. Unit mocks do not prove real database race behavior.

PostgreSQL-specific code in new implementation: **NO**.
New migration fully MySQL-compatible: **YES**, targeting MySQL 8.0, static review only.
Existing main migrations changed: **NO**.
Destructive SQL: **NO**.
Ready to test against MySQL DEV: **YES**, once DEV/Meta/ENV are supplied.

No migration was applied, no db push or deployment was run, no production DB was connected, and no DATABASE_URL file was modified. Existing deployment scripts still auto-apply migrations when invoked; this task did not invoke them.
