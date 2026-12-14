/*
 * Hàm thuần cho danh sách lịch sử hoạt động (state của useActivity).
 *
 * Log đến từ hai nguồn: các trang tải bằng API và sự kiện socket `activity:created` (server phát cho CẢ phòng, kể cả
 * người vừa thao tác). Nên mọi hàm idempotent theo `id`, và trả về NGUYÊN state khi không có gì đổi.
 *
 * Thứ tự: mới nhất trước (createdAt giảm dần, rồi id giảm dần), khớp `orderBy` của server. Log không bị sửa hay xóa,
 * nên khác bình luận, không có hàm "xóa" hay "thay" ở đây.
 */
import type { ActivityLog, Paginated } from '../types';

export interface ActivityState {
  /** Log đã tải, mới nhất trước */
  items: ActivityLog[];
  /** Cursor để tải trang cũ hơn; null = đã hết */
  nextCursor: string | null;
}

export const initialActivityState: ActivityState = { items: [], nextCursor: null };

/** Số âm nếu `a` phải đứng trước `b` (mới hơn đứng trước). */
function compareNewestFirst(a: Pick<ActivityLog, 'id' | 'createdAt'>, b: Pick<ActivityLog, 'id' | 'createdAt'>): number {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return tb - ta;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/**
 * Thêm một log mới lên đầu danh sách (sự kiện `activity:created`). Đã có cùng `id` thì không thêm lần nữa: server phát
 * cả cho người thao tác, và request tải trang đầu có thể đã chứa log này.
 */
export function prependActivity(state: ActivityState, log: ActivityLog): ActivityState {
  if (state.items.some((item) => item.id === log.id)) return state;
  const index = state.items.findIndex((item) => compareNewestFirst(log, item) < 0);
  const items = index === -1 ? [...state.items, log] : [...state.items.slice(0, index), log, ...state.items.slice(index)];
  return { ...state, items };
}

/** Nối một trang CŨ HƠN ("Xem thêm"): bỏ log trùng id, cursor lấy từ trang vừa tải. */
export function appendActivityPage(state: ActivityState, page: Paginated<ActivityLog>): ActivityState {
  const known = new Set(state.items.map((item) => item.id));
  const fresh = page.items.filter((item) => !known.has(item.id));
  if (fresh.length === 0 && page.nextCursor === state.nextCursor) return state;
  const items = fresh.length === 0 ? state.items : [...state.items, ...fresh].sort(compareNewestFirst);
  return { items, nextCursor: page.nextCursor };
}

/**
 * Áp TRANG ĐẦU vừa tải lại (khi kết nối lại / vào lại phòng, để bù log đã lỡ).
 *
 * - Trang đầu GIAO NHAU với danh sách đang có (có ít nhất một `id` chung): hai bên liền mạch, không hở khoảng nào.
 *   Hợp nhất theo id. Nếu danh sách còn giữ log CŨ HƠN cuối trang đầu (đã bấm "Xem thêm") thì giữ `state.nextCursor`
 *   (kể cả null = đã tải hết) để "Xem thêm" không tải lặp các trang đang hiện; không thì dùng `page.nextCursor`.
 * - KHÔNG giao nhau (hơn một trang log mới phát sinh lúc mất kết nối): giữa trang đầu và phần cũ có thể còn log chưa
 *   tải, nên bỏ hết phần cũ và lấy `page.nextCursor` mới, "Xem thêm" sẽ đi tiếp liền mạch từ cuối trang đầu. Log MỚI
 *   HƠN đầu trang (đến qua socket trong lúc request còn bay, ảnh chụp có thể cũ hơn) vẫn được giữ.
 * - Trang đầu rỗng: giữ nguyên (dự án không có log nào thì danh sách cũng không thể có).
 */
export function replaceFirstActivityPage(state: ActivityState, page: Paginated<ActivityLog>): ActivityState {
  const first = page.items[0];
  const last = page.items[page.items.length - 1];
  if (!first) return state;

  const pageIds = new Set(page.items.map((item) => item.id));
  const overlaps = state.items.some((item) => pageIds.has(item.id));

  let kept: ActivityLog[];
  if (overlaps) {
    kept = state.items.filter((item) => !pageIds.has(item.id));
  } else {
    // Chỉ giữ log mới hơn đầu trang (đến qua socket sau lúc server chụp trang này)
    kept = state.items.filter((item) => compareNewestFirst(item, first) < 0);
  }
  const items = [...page.items, ...kept].sort(compareNewestFirst);

  let nextCursor = page.nextCursor;
  if (overlaps && kept.some((item) => compareNewestFirst(item, last) > 0)) nextCursor = state.nextCursor;

  const same =
    items.length === state.items.length && items.every((item, i) => item.id === state.items[i].id) && nextCursor === state.nextCursor;
  return same ? state : { items, nextCursor };
}
