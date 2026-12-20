# Shared inbox read state

Facebook and Zalo conversation lists expose “Đánh dấu chưa đọc” / “Đánh dấu đã đọc”. Opening a conversation marks it read. Merely loading or refreshing the list does not open a default conversation or clear another operator’s unread mark.

Manual unread marks are stored separately from incoming-message counts. They lead the list (newest mark first), ahead of pinned and recent conversations. Opening or explicitly marking a conversation read clears the manual priority, returning it to the usual pinned/message ordering. Read actions do not change the last-message time. A manual mark contributes at least one to the displayed unread count, even without a new message.

Facebook shares the conversation row across users with Page access and broadcasts changes through the existing SSE stream. Zalo keeps the account owner’s read watermark and manual marker together. An authorized org admin viewing a member’s inbox changes that same owner state through the organization endpoint; it does not create a separate admin watermark. Existing account and organization access checks remain in force. No customer-facing Zalo seen receipt is sent.

TikTok currently has reporting/comments APIs but no conversation inbox in this repository.

## Database rollout

Apply migration `20261116040000_shared_inbox_unread` before starting the updated backend. It adds nullable `marked_unread_at` columns and backfills existing Zalo owner markers.

```sh
npm run prisma:deploy
npm run prisma:generate
npm run build
```

The migration was applied to the local `localhost:3306/martech100` database on 2026-11-16 for manual testing. Other environments still need to apply it before starting the updated backend.

## Verification

Backend: `npm test -- --runInBand inbox-query.service.spec zalo-inbox-state.service.spec unified-inbox.service.spec organizations.service.spec`

Frontend (dev server on localhost:3030): `node --test tests/inbox-read-state.browser.mjs tests/notification-navigation.browser.mjs`

The browser tests intercept API calls with fixtures shared across client sessions. They cover both channels on desktop/mobile, persistence across reload, teammate visibility, priority restoration, opening a conversation, explicit read actions, and marking an already open conversation unread without immediately consuming it. They do not replace a database integration test after migration.

The broader backend inbox/organization suite has two existing failures in `zalo-inbox-sync.service.spec.ts`: “pages back using the oldest message of each page” and “stops paging when Zalo repeats the page instead of going older”. Both failures were reproduced on untouched main (`c4e12eb`).
