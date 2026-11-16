# MARTECH 100 UI audit

This suite audits the real frontend with Chromium and WebKit. It never submits
messages, uploads, customer changes, deletion, synchronization or read receipts.
Browser requests using methods other than GET/HEAD/OPTIONS are intercepted and
answered locally with HTTP 409. These intentional blocks are recorded separately
from backend failures. Do not remove the write guard when running against real data.

## Setup

```powershell
npx playwright install chromium webkit
node tools/ui-audit/proxy.mjs
```

The proxy forwards `localhost:3000` to the existing frontend at `localhost:3030`.
Open `http://localhost:3000` in the browser that already has a valid localhost
session. The proxy verifies that session with `/api/auth/me` and stores only the
two existing HTTP-only session cookies in the OS temporary directory. No account
passwords are read or entered, and no session values are saved in source. The proxy itself blocks writes.
For an app already running on 3000, use a different `AUDIT_PROXY_PORT` and set
`AUDIT_BASE_URL` to that port. Stop the temporary proxy and remove the temporary
`martech-ui-audit-session.json` when finished.

```powershell
npm run audit:ui -- --phase=before
# Apply frontend fixes, then:
npm run audit:ui -- --phase=after
```

Use a production build for stable screenshots if possible. Set
`AUDIT_BASE_URL=http://localhost:3001` when testing `next start --port 3001`.
Read-only server rendering may still call backend GET endpoints. API-dependent
screens require real data and the user's existing permissions.

## Results and scope

- `artifacts/ui-audit/{before,after}/results.json`: protected routing, screenshots,
  page overflow, console/runtime errors, API errors, unresolved dynamic routes.
- `results-public.json`: login, registration and public/legal pages.
- `interactions/`: notification menus, sidebar, Escape and login validation.
- `chat/`: actual Zalo conversations, separate connected-response fixture and
  synthetic Facebook records; no sends. Touch contexts test chat selection,
  drafts, attachments, emoji, stickers, menus and a viewport reduced to 440px.
- `forms/`: settings, empty organization/registration validation, malformed API
  responses, mobile search; changes remain in browser state and are not saved.

Viewport widths: 1920, 1440, 1280, 1024, 900, 768, 430, 390, 375, 320.
`AUDIT_ROUTES` accepts a comma-separated subset for a targeted rerun and merges
updated results into the existing route matrix. `AUDIT_ENGINES` accepts
`chromium,webkit`. `AUDIT_STORAGE_STATE` can point to an existing Playwright
session file. Reports/screenshots are local and git-ignored; they may contain
customer data. No publishing, committing or deployment is part of this suite.

WebKit/touch emulation and viewport resizing do not reproduce the physical iOS
keyboard. Check that final behavior on an actual iPhone before claiming hardware
coverage. Dynamic routes are only visited when a real matching link is discovered;
unavailable IDs and restricted admin screens are reported as coverage limits.

## Zalo message actions

`node tools/ui-audit/zalo-message-actions.mjs` checks the upgraded message toolbar,
menus, submenu, reply focus, forwarding to multiple recipients, selection, real
details, confirmation dialogs and failure handling on Chromium/WebKit at 1440,
1024, 430, 390 and 375px. It requires connected real Zalo conversations and two
destination conversations under the same source account; it fails rather than
fabricating message data. Mutation requests are answered locally with 409.
Results and screenshots are in `artifacts/ui-audit/zalo-actions/`. See
`docs/zalo-message-actions-2026-10-14.md` for capabilities and backend gaps.
