// API lịch sử hoạt động: GET /projects/:projectId/activity (mọi thành viên đều xem được).
import type { ActivityLog, Paginated } from '../types';
import { api } from './client';

export interface ListActivityOptions {
  /**
   * Chỉ lấy lịch sử của một thẻ (kèm bình luận và checklist của thẻ). Chú ý tên tham số: API dùng `?taskId=`,
   * còn đường dẫn mở thẻ trên trang bảng dùng `?task=<id>`.
   */
  taskId?: string;
  /** 1–100, server mặc định 30 */
  limit?: number;
  /** `nextCursor` của lần tải trước; bỏ trống để lấy trang mới nhất */
  cursor?: string | null;
  signal?: AbortSignal;
}

/** Mới nhất trước. `nextCursor = null` là đã hết. */
export function listActivity(projectId: string, options: ListActivityOptions = {}): Promise<Paginated<ActivityLog>> {
  const { taskId, limit, cursor, signal } = options;
  return api.get<Paginated<ActivityLog>>(`/projects/${projectId}/activity`, { query: { taskId, limit, cursor }, signal });
}
