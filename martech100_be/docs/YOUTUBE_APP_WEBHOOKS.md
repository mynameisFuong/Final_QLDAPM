# YouTube App webhooks

The existing App webhook endpoints can subscribe to these YouTube event types:

| Event | Trigger | Data |
| --- | --- | --- |
| `youtube.video.uploaded` | An upload initiated in Martech100 succeeds and the video is stored locally. This includes private and unlisted uploads. | `channelId`, `videoId`, `title`, `privacyStatus`, `url` |
| `youtube.video.discovered` | A channel sync stores a video not previously in the database, after the channel's initial backfill has completed. | `channelId`, `videoId`, `title`, `publishedAt`, `url` |
| `youtube.comment.received` | A channel sync observes a new top-level comment ID on a connected video. | `channelId`, `videoId`, `commentId`, `authorDisplayName`, `text`, `publishedAt`, `url` |
| `youtube.channel.connected` | A Google OAuth callback successfully grants or renews access to a channel. | `channelId`, `title` |
| `youtube.channel.disconnected` | A user removes their active channel connection. Stored channel data is retained. | `channelId` |
| `youtube.comment.replied` | A reply submitted from Martech100 succeeds on YouTube. | `channelId`, `videoId`, `parentCommentId`, `replyId`, `text`, `url` |
| `youtube.channel.synced` | A channel sync completes successfully, including a bounded initial-backfill page. | `channelId`, `synced`, `unavailable`, `backfillComplete` |

The event uses the signed-in user who performed the action (or initiated the OAuth grant). Personal Apps owned by that user and organization Apps shared with that user can receive it. Delivery sends an HTTP POST with `id`, `appId` (the receiving App's public ID), `event`, `createdAt`, and `data`. The `X-Webhook-Signature` HMAC-SHA256 header is calculated over the complete raw JSON body with that App's secret. An empty event selection receives every event. The App UI reads its choices from `GET /webhook-apps/event-types`, so it needs no hard-coded frontend change.

Comment detection is polling-based, **not realtime**. A sync scans only videos on its bounded upload-playlist/recheck page whose comment count differs from the last successful scan. The first scan of an existing video stores up to 100 recent top-level comment IDs as a baseline without sending historical notifications. Later scans emit only newly observed IDs, with durable deduplication in `youtube_observed_comments`. Videos uploaded through Martech100 start with a zero-comment baseline. A burst exceeding 100 comments between scans, replies, or a delete-and-replace that leaves the count unchanged may not be detected.

Apply Prisma migrations before using the feature (`npx prisma migrate deploy`), then register a public HTTPS receiver in the App page and select the desired YouTube events. The receiver should verify `X-Webhook-Signature` using the App Secret. Delivery is best-effort like the existing Facebook App webhooks: a failing receiver is logged and does not fail an upload or channel sync; automatic retry is not implemented.
