/*
 * Chế độ xem của trang bảng <-> query string của URL. Toàn hàm thuần (không đọc window, không gọi API).
 *
 *   ?view=list|calendar   (không có = "board", mặc định)
 *   ?sort=title|column|assignee|due|labels&dir=asc|desc   (chỉ có nghĩa ở view Danh sách)
 *   ?month=YYYY-MM   (chỉ có nghĩa ở view Lịch, xem utils/calendar.ts)
 *
 * Nằm cạnh ?task= và bộ lọc (utils/boardFilter.ts). Mọi lần ghi URL vẫn đi qua `updateParams` của BoardPage, nên
 * đổi view không làm mất bộ lọc hay thẻ đang mở. Ghi bằng `replace` (như bộ lọc): view là CÁCH NHÌN vào cùng một
 * trang, không phải trang mới, nên nút Back rời khỏi trang bảng chứ không lùi qua từng lần đổi view.
 */
import type { SortDir, SortKey, SortState } from './taskSort';
import { SORT_KEYS } from './taskSort';

export type BoardView = 'board' | 'list' | 'calendar';

/** Các tham số thuộc về chế độ xem (không gồm bộ lọc và ?task=). */
const VIEW_PARAMS = ['view', 'sort', 'dir', 'month'] as const;

/** Đọc view từ URL. Giá trị lạ coi như "board". */
export function parseView(params: URLSearchParams): BoardView {
  const view = params.get('view');
  return view === 'list' || view === 'calendar' ? view : 'board';
}

/**
 * Đổi view (sửa `params` tại chỗ). Rời một view thì xóa luôn tham số riêng của nó (sort/dir của Danh sách,
 * month của Lịch) để URL sạch và lần sau vào lại view đó bắt đầu từ mặc định.
 */
export function writeView(params: URLSearchParams, view: BoardView): void {
  if (view === 'board') params.delete('view');
  else params.set('view', view);
  if (view !== 'list') {
    params.delete('sort');
    params.delete('dir');
  }
  if (view !== 'calendar') params.delete('month');
}

/** Cách sắp xếp trên URL; null = thứ tự trên bảng (cột rồi vị trí). */
export function parseSort(params: URLSearchParams): SortState | null {
  const key = params.get('sort');
  if (!key || !(SORT_KEYS as readonly string[]).includes(key)) return null;
  const dir: SortDir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  return { key: key as SortKey, dir };
}

export function writeSort(params: URLSearchParams, sort: SortState | null): void {
  if (!sort) {
    params.delete('sort');
    params.delete('dir');
    return;
  }
  params.set('sort', sort.key);
  if (sort.dir === 'desc') params.set('dir', 'desc');
  else params.delete('dir');
}

/** Xóa mọi tham số chế độ xem (dùng khi đổi sang dự án khác). */
export function resetViewParams(params: URLSearchParams): void {
  for (const key of VIEW_PARAMS) params.delete(key);
}

export function hasViewParams(params: URLSearchParams): boolean {
  return VIEW_PARAMS.some((key) => params.has(key));
}
