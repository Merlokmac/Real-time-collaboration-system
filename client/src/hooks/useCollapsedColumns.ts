/*
 * Các cột đang thu gọn của một dự án, lưu ở trình duyệt này (utils/storage.ts), tách theo người dùng VÀ theo dự án
 * (khóa `collapsedColumns:<projectId>`), nên thu gọn "Hoàn thành" ở dự án này không ảnh hưởng dự án khác.
 *
 * Cột bị xóa (kể cả do người khác xóa qua realtime) thì id của nó không còn ý nghĩa:
 *   - `collapsedIds` (giá trị trả về) luôn lọc theo các cột còn tồn tại, nên id cũ không bao giờ ảnh hưởng giao diện;
 *   - đồng thời dọn id cũ khỏi bộ nhớ. Chỉ dọn khi chắc chắn danh sách cột là của đúng dự án này (mỗi cột mang projectId),
 *     tránh xóa nhầm lúc bảng đang tải hoặc vừa đổi dự án và còn hiện cột của dự án trước.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { isStringArray, readPref, writePref } from '../utils/storage';

const prefKey = (projectId: string) => `collapsedColumns:${projectId}`;

export function useCollapsedColumns(
  userId: string,
  projectId: string,
  columns: ReadonlyArray<{ id: string; projectId: string }>,
) {
  const [storedIds, setStoredIds] = useState<string[]>(() => readPref(prefKey(projectId), userId, [], isStringArray));

  // Đổi dự án: đọc lại theo dự án mới (điều chỉnh state ngay lúc render thay vì useEffect, như BoardPage)
  const [ownerKey, setOwnerKey] = useState(`${userId}/${projectId}`);
  if (ownerKey !== `${userId}/${projectId}`) {
    setOwnerKey(`${userId}/${projectId}`);
    setStoredIds(readPref(prefKey(projectId), userId, [], isStringArray));
  }

  const boardIsForThisProject = columns.length > 0 && columns.every((c) => c.projectId === projectId);

  const collapsedIds = useMemo(() => {
    if (!boardIsForThisProject) return new Set<string>();
    const existing = new Set(columns.map((c) => c.id));
    return new Set(storedIds.filter((id) => existing.has(id)));
  }, [boardIsForThisProject, columns, storedIds]);

  // Dọn id của cột đã bị xóa khỏi bộ nhớ (không đổi state, chỉ ghi lại bộ nhớ)
  useEffect(() => {
    if (boardIsForThisProject && collapsedIds.size !== storedIds.length) {
      writePref(prefKey(projectId), userId, [...collapsedIds]);
    }
  }, [boardIsForThisProject, collapsedIds, storedIds, projectId, userId]);

  const toggleCollapsed = useCallback(
    (columnId: string) => {
      const next = collapsedIds.has(columnId)
        ? [...collapsedIds].filter((id) => id !== columnId)
        : [...collapsedIds, columnId];
      setStoredIds(next);
      writePref(prefKey(projectId), userId, next);
    },
    [collapsedIds, projectId, userId],
  );

  return { collapsedIds, toggleCollapsed };
}
