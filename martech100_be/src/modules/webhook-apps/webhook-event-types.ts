/**
 * Every event name a webhook can subscribe to, kept in sync by hand with the
 * `eventName` of each `WebhookEvent` subclass under `./events`. Exposed via
 * `GET /webhook-apps/event-types` so the frontend can render a fixed list of
 * checkboxes instead of free-text event names.
 *
 * `group` is the heading the list is rendered under. It lives here rather than
 * being derived from the name prefix in the UI, so the one place that knows
 * which events exist also decides how they are grouped — adding a platform
 * needs no frontend change. Labels are written to read under their heading,
 * so they do not repeat the platform.
 */
export const WEBHOOK_EVENT_TYPES = [
  {
    name: 'facebook.message.sent',
    group: 'Facebook',
    label: 'Tin nhắn đã gửi',
  },
  {
    name: 'facebook.message.received',
    group: 'Facebook',
    label: 'Tin nhắn đã nhận',
  },
  {
    name: 'facebook.post.published',
    group: 'Facebook',
    label: 'Bài viết đã đăng',
  },
  { name: 'zalo.message.received', group: 'Zalo', label: 'Tin nhắn đã nhận' },
  { name: 'zalo.message.sent', group: 'Zalo', label: 'Tin nhắn đã gửi' },
  {
    name: 'zalo.message.recalled',
    group: 'Zalo',
    label: 'Tin nhắn bị thu hồi',
  },
  { name: 'zalo.reaction.updated', group: 'Zalo', label: 'Cảm xúc thay đổi' },
  {
    name: 'zalo.conversation.updated',
    group: 'Zalo',
    label: 'Hội thoại cập nhật',
  },
  {
    name: 'zalo.connection.updated',
    group: 'Zalo',
    label: 'Trạng thái kết nối nick',
  },
  {
    name: 'zalo.bulk.campaign.started',
    group: 'Zalo gửi hàng loạt',
    label: 'Chiến dịch bắt đầu chạy',
  },
  {
    name: 'zalo.bulk.campaign.paused',
    group: 'Zalo gửi hàng loạt',
    label: 'Chiến dịch tạm dừng',
  },
  {
    name: 'zalo.bulk.campaign.completed',
    group: 'Zalo gửi hàng loạt',
    label: 'Chiến dịch hoàn tất',
  },
  {
    name: 'zalo.bulk.campaign.cancelled',
    group: 'Zalo gửi hàng loạt',
    label: 'Chiến dịch bị hủy',
  },
  {
    name: 'zalo.bulk.recipient.finished',
    group: 'Zalo gửi hàng loạt',
    label: 'Xong một người nhận',
  },
  {
    name: 'zalo.bulk.message.sent',
    group: 'Zalo gửi hàng loạt',
    label: 'Gửi tin thành công',
  },
  {
    name: 'zalo.bulk.message.failed',
    group: 'Zalo gửi hàng loạt',
    label: 'Gửi tin thất bại',
  },
  { name: 'youtube.video.uploaded', group: 'YouTube', label: 'Video upload thành công' },
  { name: 'youtube.video.discovered', group: 'YouTube', label: 'Phát hiện video mới khi đồng bộ' },
  { name: 'youtube.comment.received', group: 'YouTube', label: 'Phát hiện bình luận mới khi đồng bộ' },
  { name: 'youtube.channel.connected', group: 'YouTube', label: 'Kết nối hoặc cấp quyền lại cho kênh' },
  { name: 'youtube.channel.disconnected', group: 'YouTube', label: 'Ngắt kết nối kênh' },
  { name: 'youtube.comment.replied', group: 'YouTube', label: 'Đã trả lời bình luận' },
  { name: 'youtube.channel.synced', group: 'YouTube', label: 'Đồng bộ kênh hoàn tất' },
] as const;
