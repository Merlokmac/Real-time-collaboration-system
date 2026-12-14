/*
 * Sắp xếp các dòng của view Danh sách. Hàm thuần, không đổi mảng gốc.
 *
 *   - Chữ tiếng Việt so bằng localeCompare('vi') nên "Đà" đứng sau "Da", không bị đẩy xuống cuối bảng chữ cái.
 *   - Dòng THIẾU giá trị (không có hạn, chưa giao, không có nhãn) luôn xuống cuối, cả khi sắp giảm dần: người dùng
 *     bấm sắp theo hạn là để thấy thẻ có hạn trước.
 *   - Hai dòng bằng nhau giữ thứ tự cũ (Array.prototype.sort ổn định), tức thứ tự trên bảng.
 */
import type { Task } from '../types';
import { dueDateKey } from './dates';

export type SortKey = 'title' | 'column' | 'assignee' | 'due' | 'labels';
export type SortDir = 'asc' | 'desc';
export interface SortState {
  key: SortKey;
  dir: SortDir;
}

export const SORT_KEYS: readonly SortKey[] = ['title', 'column', 'assignee', 'due', 'labels'];

/** Một dòng của danh sách: thẻ kèm thông tin cột chứa nó. */
export interface ListRow {
  task: Task;
  /** Thứ tự của cột trên bảng (0, 1, 2...) */
  columnIndex: number;
  columnName: string;
  /** Cột có cờ "hoàn thành" */
  columnIsDone: boolean;
}

const compareText = (a: string, b: string) => a.localeCompare(b, 'vi');

/** Giá trị để so sánh của một dòng; null = thiếu giá trị (xuống cuối). */
function sortValue(row: ListRow, key: SortKey): string | number | null {
  const { task } = row;
  switch (key) {
    case 'title':
      return task.title;
    case 'column':
      return row.columnIndex;
    case 'assignee':
      return task.assignee?.name ?? null;
    case 'due':
      // Chuỗi YYYY-MM-DD so sánh theo chữ cũng đúng thứ tự thời gian
      return dueDateKey(task);
    case 'labels':
      // Theo tên nhãn đầu tiên (nhãn của thẻ đã được sắp theo tên)
      return task.labels[0]?.name ?? null;
  }
}

export function sortRows(rows: ListRow[], sort: SortState | null): ListRow[] {
  if (!sort) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = sortValue(a, sort.key);
    const right = sortValue(b, sort.key);
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    if (typeof left === 'number' && typeof right === 'number') return sign * (left - right);
    return sign * compareText(String(left), String(right));
  });
}
