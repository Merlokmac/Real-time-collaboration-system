// API thông báo của người đăng nhập: /notifications (độc lập theo tài khoản, không theo dự án).
import type { NotificationItem, NotificationPage } from '../types';
import { api } from './client';

export interface ListNotificationsOptions {
  /** true: chỉ lấy thông báo chưa đọc */
  unread?: boolean;
  /** `nextCursor` của lần tải trước; bỏ trống để lấy trang mới nhất */
  cursor?: string | null;
  /** 1–100, server mặc định 30 */
  limit?: number;
  signal?: AbortSignal;
}

/** Danh sách thông báo mới nhất trước kèm `unreadCount`. `nextCursor = null` là đã hết. */
export function listNotifications(options: ListNotificationsOptions = {}): Promise<NotificationPage> {
  const { unread, cursor, limit, signal } = options;
  return api.get<NotificationPage>('/notifications', {
    query: { unread: unread ? 'true' : undefined, cursor, limit },
    signal,
  });
}

/** Tổng số thông báo chưa đọc (nhẹ, dùng lúc mới mở app và khi quay lại tab). */
export async function getUnreadNotificationCount(options?: { signal?: AbortSignal }): Promise<number> {
  const { count } = await api.get<{ count: number }>('/notifications/unread-count', options);
  return count;
}

/** Đánh dấu một thông báo đã đọc (idempotent trên server; 404 nếu thông báo đã bị xóa). */
export async function markNotificationRead(notificationId: string): Promise<NotificationItem> {
  const { notification } = await api.patch<{ notification: NotificationItem }>(
    `/notifications/${notificationId}/read`,
  );
  return notification;
}

/** Đánh dấu toàn bộ thông báo chưa đọc của mình là đã đọc. */
export async function markAllNotificationsRead(): Promise<number> {
  const { updated } = await api.post<{ updated: number }>('/notifications/read-all');
  return updated;
}

/** Xóa hẳn một thông báo của mình (404 nếu đã bị xóa ở tab khác hoặc thẻ bị xóa theo cascade). */
export function deleteNotification(notificationId: string): Promise<void> {
  return api.delete(`/notifications/${notificationId}`);
}
