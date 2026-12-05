/*
 * Cập nhật tiêu đề tab trình duyệt (`document.title`) theo từng trang (side effect trong useEffect).
 * Khi trang bị gỡ (unmount), khôi phục tiêu đề mặc định để tránh sót tiêu đề cũ ở route không tự đặt.
 */
import { useEffect } from 'react';

const APP_TITLE = 'Kanban cộng tác';

export function useDocumentTitle(title?: string) {
  useEffect(() => {
    const trimmed = title?.trim();
    document.title = trimmed ? `${trimmed} · ${APP_TITLE}` : APP_TITLE;
    return () => {
      document.title = APP_TITLE;
    };
  }, [title]);
}
