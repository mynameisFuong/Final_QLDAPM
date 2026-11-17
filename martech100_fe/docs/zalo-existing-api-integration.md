# Zalo: integration with existing backend APIs

Use the chat header's search, conversation management, and information buttons.
They share one contextual panel beside the timeline, with a stacked chat/panel
layout on small screens. No conversation-tools modal or page overlay is used.
Provider lists are fetched only when their section is opened or refreshed.
Other employees' inboxes retain their existing access behavior.

Thread search uses the existing `q`, `senderId`, `from`, `to`, and `cursor`
parameters. Dates are converted from the device's local day boundaries to ISO
timestamps. Stale requests are aborted, filters reset pagination, and only the
current request's results are shown. Choosing a result fetches its message
context if necessary, focuses/highlights the stored message ID, and leaves the
composer draft and chat DOM mounted. The other-employee view searches only its
already authorized loaded messages and discloses that coverage limitation.

The information panel exposes group management, polls, reminders, settings,
shared media and CRM context. Voice upload/recording is also reachable from the
composer toolbar. Unsupported operations remain visibly unavailable according
to backend capabilities; no substitute data is generated.

| UI | Existing backend routes under `/api/v1/inbox/zalo` |
| --- | --- |
| Global search, account/type/date filters, cursor pages | `GET search` |
| Thread search beyond loaded messages | `GET conversations/:id/search` |
| Group name/avatar, removal, grant/revoke admin | `groups/:id/*` |
| Polls, creation, options, voting, closing | `conversations/:id/polls/*` |
| Reminder list, create, edit, cancel | `conversations/:id/reminders/*` |
| Employee preferences, timed mute, explicit native opt-in | `GET/PATCH conversations/:id/preferences` |
| Voice upload and playback | `POST conversations/:id/voice`, `GET messages/:id/voice` |
| Checking an uncertain action | `GET actions/:requestId` |

No backend endpoints, database migrations or new provider capabilities were added.
Backend ownership checks and live group authorization remain authoritative.
Group controls require verified cached management permissions before enabling.

## Implementation

- `zalo-tool-routes.ts` limits the new proxy to the methods and paths used by
  these integrations. `fetchFromApi` verifies the signed session and supplies the
  backend JWT. The tools routes bypass Next Proxy body cloning for streaming
  uploads; authentication still happens inside the route handler.
- `useToolResource` aborts obsolete reads and scopes results to their request.
  Search is debounced, paginated, and limited to data already synchronized.
- `useToolAction` checks backend confirmation. An opaque UUID keyed by a payload
  digest survives tab changes and reloads in session storage. Retrying an
  uncertain action reuses that UUID, without automatically resending. File bytes
  and message text are never persisted by this mechanism. A new UUID is allowed
  after success or a verified explicit provider rejection.
- Voice accepts the backend's AAC/M4A formats, 10 MB maximum and five minutes.
  Recording is offered only if the browser can produce MP4 audio; other browsers
  can upload an existing recording. Audio loads on demand. Group avatars accept
  JPEG up to 5 MB, with final signature/dimension checks performed by the backend.

## Validation

With the local FE running and its normal `.env`/`.env.local` files available:

```sh
npm run audit:zalo-tools
npm run build
```

The browser audit uses synthetic fixtures at 1440 px, 1024 px, and 390 px. All browser API
requests are intercepted: it never sends messages, edits groups, or changes real
Zalo data. It checks search, poll voting, reminder edits, group permissions and
mutations, avatar/voice multipart requests, local timed mute, request ID reuse,
panel bounds and keyboard dismissal. It also verifies sender/date/cursor search
parameters, jumping to an unloaded message, unchanged chat DOM and draft, and
direct navigation from group information to polls. An unauthenticated request separately
verifies that the actual tools proxy requires a valid session.

Live provider mutations require a designated test conversation; they were not
used for this integration check.
