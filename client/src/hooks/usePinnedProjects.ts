/*
 * Danh sách dự án đã ghim của người dùng, lưu ở trình duyệt này (xem utils/storage.ts): server chưa có chức năng ghim,
 * nên ghim chỉ có tác dụng trên máy và trình duyệt đang dùng, và tách riêng theo tài khoản.
 */
import { useCallback, useState } from 'react';
import { isStringArray, readPref, writePref } from '../utils/storage';

const PINNED_KEY = 'pinnedProjects';

export function usePinnedProjects(userId: string) {
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => readPref(PINNED_KEY, userId, [], isStringArray));

  const togglePin = useCallback(
    (projectId: string) => {
      setPinnedIds((current) => {
        const next = current.includes(projectId) ? current.filter((id) => id !== projectId) : [...current, projectId];
        writePref(PINNED_KEY, userId, next);
        return next;
      });
    },
    [userId],
  );

  /**
   * Bỏ các id không còn trong danh sách dự án (đã rời hoặc bị xóa) để không tích rác.
   * CHỈ gọi với danh sách đầy đủ (chưa lọc theo ô tìm kiếm), nếu không sẽ xóa nhầm các ghim đang bị lọc ẩn.
   */
  const pruneMissing = useCallback(
    (existingIds: string[]) => {
      setPinnedIds((current) => {
        const next = current.filter((id) => existingIds.includes(id));
        if (next.length === current.length) return current;
        writePref(PINNED_KEY, userId, next);
        return next;
      });
    },
    [userId],
  );

  return { pinnedIds, togglePin, pruneMissing };
}
