/*
 * Chuyển một NotificationItem thành câu hiển thị tiếng Việt, đoạn trích (nếu có) và đường dẫn đích.
 * Hàm thuần, null-safe: không bao giờ vỡ nếu `task` null, `meta` null hoặc backend thêm loại `type` mới.
 */
import type { NotificationItem } from '../types';

export interface FormattedNotification {
  /** Tên người gây ra thông báo */
  actorName: string;
  /** Cụm động từ sau tên người thực hiện */
  actionText: string;
  /** Đối tượng nổi bật (tên thẻ hoặc tên dự án) */
  subject: string;
  /** Đoạn trích nội dung bình luận (comment.created / comment.mentioned, có thể là bản cũ lúc tạo) */
  preview?: string;
  /** Tên dự án hiển thị ở dòng phụ (trùng subject với lời mời thì component có thể ẩn bớt) */
  projectName: string;
  /** True nếu thông báo gắn với một thẻ cụ thể */
  hasTask: boolean;
  /** Đường dẫn điều hướng khi bấm vào thông báo */
  targetUrl: string;
}

function readPreview(meta: Record<string, unknown> | null): string | undefined {
  if (!meta || typeof meta.preview !== 'string') return undefined;
  const trimmed = meta.preview.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function buildTargetUrl(item: NotificationItem): string {
  const base = `/projects/${encodeURIComponent(item.projectId)}`;
  if (item.taskId) {
    return `${base}?task=${encodeURIComponent(item.taskId)}`;
  }
  return base;
}

export function formatNotification(item: NotificationItem): FormattedNotification {
  const actorName = item.actor?.name?.trim() || 'Ai đó';
  const projectName = item.project?.name?.trim() || 'dự án';
  const storedTitle = item.meta?.taskTitle;
  const taskTitle = (typeof storedTitle === 'string' ? storedTitle.trim() : '') || item.task?.title?.trim() || null;
  const hasTask = Boolean(item.taskId && taskTitle);
  const targetUrl = buildTargetUrl(item);

  switch (item.type) {
    case 'task.assigned':
      return {
        actorName,
        actionText: taskTitle ? 'đã giao cho bạn công việc' : 'đã giao cho bạn một công việc trong',
        subject: taskTitle ?? projectName,
        projectName,
        hasTask,
        targetUrl,
      };

    case 'comment.created':
      return {
        actorName,
        actionText: taskTitle ? 'đã bình luận trong' : 'đã bình luận trong dự án',
        subject: taskTitle ?? projectName,
        preview: readPreview(item.meta),
        projectName,
        hasTask,
        targetUrl,
      };

    // Chưa có ở server (backend-issues.md mục 21); `meta.preview` giống comment.created nếu backend gửi kèm
    case 'comment.mentioned':
      return {
        actorName,
        actionText: taskTitle ? 'đã nhắc đến bạn trong bình luận ở' : 'đã nhắc đến bạn trong một bình luận ở dự án',
        subject: taskTitle ?? projectName,
        preview: readPreview(item.meta),
        projectName,
        hasTask,
        targetUrl,
      };

    case 'invitation.accepted':
      return {
        actorName,
        actionText: 'đã chấp nhận lời mời tham gia dự án',
        subject: projectName,
        projectName,
        hasTask: false,
        targetUrl: `/projects/${encodeURIComponent(item.projectId)}`,
      };

    default:
      return {
        actorName,
        actionText: taskTitle ? 'có cập nhật mới ở' : 'có thông báo mới trong dự án',
        subject: taskTitle ?? projectName,
        projectName,
        hasTask,
        targetUrl,
      };
  }
}
