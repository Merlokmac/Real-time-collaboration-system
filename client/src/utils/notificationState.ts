/*
 * Hàm thuần cho danh sách thông báo của người đăng nhập (state của useNotifications).
 *
 * Thông báo đến từ hai nguồn: API phân trang cursor (`GET /notifications`) và sự kiện socket
 * `notification:created` (gửi vào phòng `user:<id>`). Mọi hàm đều idempotent theo `id` và trả về
 * NGUYÊN state nếu không có gì đổi.
 *
 * Thứ tự: mới nhất trước (`createdAt` giảm dần, rồi `id` giảm dần), khớp `orderBy` của server.
 *
 * Lưu ý về cursor (backend-issues.md mục 8): server dùng `nextCursor = items[last].id`. Nếu thông báo cuối
 * trang bị xóa (hoặc bị đánh dấu đã đọc khi đang lọc "Chưa đọc") thì phải dời cursor sang phần tử cuối còn lại;
 * nếu danh sách vừa rỗng mà vẫn còn trang cũ hơn (`nextCursor !== null`) thì tăng `reloadRequests` để hook
 * tải lại trang đầu thay vì làm mất các thông báo cũ hơn.
 */
import type { IsoDateString, NotificationItem, Paginated } from '../types';

export type NotificationFilter = 'all' | 'unread';

export interface NotificationState {
  /** Thông báo đã tải của bộ lọc hiện tại, mới nhất trước */
  items: NotificationItem[];
  /** Cursor để tải trang cũ hơn; null = đã hết */
  nextCursor: string | null;
  /** Bộ đếm tăng khi danh sách bị gỡ hết nhưng vẫn còn trang cũ trên server (kích hoạt tải lại trang đầu) */
  reloadRequests: number;
}

export const initialNotificationState: NotificationState = {
  items: [],
  nextCursor: null,
  reloadRequests: 0,
};

/** Số âm nếu `a` phải đứng trước `b` (mới hơn đứng trước). */
function compareNewestFirst(
  a: Pick<NotificationItem, 'id' | 'createdAt'>,
  b: Pick<NotificationItem, 'id' | 'createdAt'>,
): number {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return tb - ta;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/** Chèn thông báo mới lên đúng vị trí (sự kiện `notification:created`). Idempotent theo `id`. */
export function prependNotification(
  state: NotificationState,
  item: NotificationItem,
  filter: NotificationFilter,
): NotificationState {
  if (filter === 'unread' && item.readAt !== null) return state;
  if (state.items.some((existing) => existing.id === item.id)) return state;
  const index = state.items.findIndex((existing) => compareNewestFirst(item, existing) < 0);
  const items =
    index === -1 ? [...state.items, item] : [...state.items.slice(0, index), item, ...state.items.slice(index)];
  return { ...state, items };
}

/** Nối một trang CŨ HƠN ("Xem thêm"): bỏ trùng theo `id`, cập nhật `nextCursor` từ trang vừa tải. */
export function appendNotificationPage(
  state: NotificationState,
  page: Paginated<NotificationItem>,
): NotificationState {
  const known = new Set(state.items.map((item) => item.id));
  const fresh = page.items.filter((item) => !known.has(item.id));
  if (fresh.length === 0 && page.nextCursor === state.nextCursor) return state;
  const items = fresh.length === 0 ? state.items : [...state.items, ...fresh].sort(compareNewestFirst);
  return { ...state, items, nextCursor: page.nextCursor };
}

/**
 * Áp TRANG ĐẦU vừa tải lại (mở lại hộp thông báo, quay lại tab, kết nối lại socket, hoặc phục hồi cursor rỗng).
 *
 * - Trang đầu rỗng: danh sách trở về rỗng (`nextCursor = null`) vì toàn bộ thông báo có thể đã bị xóa hoặc
 *   đánh dấu đã đọc ở tab khác. (Thông báo realtime đến trong lúc request đang bay được hook phát lại ngay sau.)
 * - Trang đầu GIAO NHAU với danh sách đang có: hợp nhất phần cũ hơn cuối trang đầu (nếu `page.nextCursor !== null`),
 *   bỏ những mục nằm trong khoảng trang đầu nhưng không còn trên server (đã xóa hoặc đã đọc ở tab khác).
 * - KHÔNG giao nhau (>30 thông báo mới phát sinh khi mất mạng): bỏ phần cũ và lấy `page.nextCursor` mới để tránh
 *   khoảng trống dữ liệu giữa trang đầu và phần cũ.
 */
export function replaceFirstNotificationPage(
  state: NotificationState,
  page: Paginated<NotificationItem>,
  options: { resetCursor?: boolean } = {},
): NotificationState {
  const first = page.items[0];
  const last = page.items[page.items.length - 1];
  if (!first) {
    if (state.items.length === 0 && state.nextCursor === null) return state;
    return { ...state, items: [], nextCursor: null };
  }

  const pageIds = new Set(page.items.map((item) => item.id));
  const overlaps = state.items.some((item) => pageIds.has(item.id));

  const kept = state.items.filter((item) => {
    if (pageIds.has(item.id)) return false;
    if (compareNewestFirst(item, first) < 0) return true;
    return overlaps && page.nextCursor !== null && compareNewestFirst(item, last) > 0;
  });
  const items = [...page.items, ...kept].sort(compareNewestFirst);

  let nextCursor = page.nextCursor;
  const hasOlderKept = kept.some((item) => compareNewestFirst(item, last) > 0);
  if (overlaps && hasOlderKept && !options.resetCursor) {
    const stillListed = state.nextCursor !== null && items.some((item) => item.id === state.nextCursor);
    nextCursor = state.nextCursor === null ? null : stillListed ? state.nextCursor : items[items.length - 1].id;
  }

  const same =
    items.length === state.items.length &&
    items.every(
      (item, i) =>
        item.id === state.items[i].id &&
        item.readAt === state.items[i].readAt &&
        item.project.name === state.items[i].project.name &&
        (item.task?.title ?? null) === (state.items[i].task?.title ?? null),
    ) &&
    nextCursor === state.nextCursor;
  return same ? state : { ...state, items, nextCursor };
}

/**
 * Gỡ một thông báo khỏi danh sách (khi xóa, gặp 404, hoặc đánh dấu đã đọc trong tab "Chưa đọc").
 * Tự dời `nextCursor` nếu đúng phần tử cuối trang; nếu danh sách rỗng mà còn trang sau thì tăng `reloadRequests`.
 */
export function removeNotification(state: NotificationState, id: string): NotificationState {
  if (!state.items.some((item) => item.id === id)) return state;
  const items = state.items.filter((item) => item.id !== id);
  if (items.length === 0 && state.nextCursor !== null) {
    return { items: [], nextCursor: null, reloadRequests: state.reloadRequests + 1 };
  }
  const nextCursor = state.nextCursor === id ? items[items.length - 1].id : state.nextCursor;
  return { ...state, items, nextCursor };
}

/** Đánh dấu một thông báo là đã đọc trong state cục bộ. */
export function markNotificationReadLocal(
  state: NotificationState,
  id: string,
  readAt: IsoDateString,
  filter: NotificationFilter,
): NotificationState {
  const index = state.items.findIndex((item) => item.id === id);
  if (index === -1) return state;
  if (filter === 'unread') {
    return removeNotification(state, id);
  }
  if (state.items[index].readAt !== null) return state;
  const items = state.items.slice();
  items[index] = { ...items[index], readAt };
  return { ...state, items };
}

/** Đánh dấu toàn bộ thông báo đang hiển thị là đã đọc. */
export function markAllNotificationsReadLocal(
  state: NotificationState,
  readAt: IsoDateString,
  filter: NotificationFilter,
): NotificationState {
  if (filter === 'unread') {
    if (state.items.length === 0 && state.nextCursor === null) return state;
    return { ...state, items: [], nextCursor: null };
  }
  if (state.items.every((item) => item.readAt !== null)) return state;
  return {
    ...state,
    items: state.items.map((item) => (item.readAt === null ? { ...item, readAt } : item)),
  };
}
