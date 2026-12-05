/*
 * Hàm thuần cho danh sách việc cần làm (checklist) của một thẻ.
 *
 * Thứ tự khớp `orderBy: [{ position: 'asc' }, { createdAt: 'asc' }]` của server.
 * Luôn suy ra `total`, `done`, `percent` từ `items` (sự kiện `checklist:updated` không gửi kèm `total`/`done`).
 */
import type { ChecklistItem } from '../types';

export interface ChecklistProgress {
  total: number;
  done: number;
  /** 0..100 (0 khi chưa có mục nào) */
  percent: number;
}

/** Sắp xếp bản sao danh sách mục theo `position` tăng dần, hòa thì theo `createdAt` tăng dần. */
export function sortChecklistItems(items: ChecklistItem[]): ChecklistItem[] {
  return [...items].sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    if (ta !== tb) return ta - tb;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** Tính tổng số mục, số đã hoàn thành và phần trăm (an toàn khi danh sách rỗng). */
export function summarizeChecklist(items: ChecklistItem[]): ChecklistProgress {
  const total = items.length;
  if (total === 0) return { total: 0, done: 0, percent: 0 };
  let done = 0;
  for (const item of items) {
    if (item.isDone) done += 1;
  }
  return { total, done, percent: Math.round((done / total) * 100) };
}

/**
 * Đổi trạng thái `isDone` cục bộ của ĐÚNG một mục (dùng cho optimistic update và rollback per-item
 * khi một request toggle thất bại trong lúc có request khác chạy song song).
 */
export function toggleItemOptimistic(
  items: ChecklistItem[],
  itemId: string,
  isDone: boolean,
): ChecklistItem[] {
  const index = items.findIndex((item) => item.id === itemId);
  if (index === -1 || items[index].isDone === isDone) return items;
  const next = items.slice();
  next[index] = { ...next[index], isDone };
  return next;
}
