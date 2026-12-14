
import type { Comment, Paginated } from '../types';

/** Bình luận đang gửi hoặc gửi lỗi, chưa có id của server. */
export interface PendingComment {
  clientId: string;
  content: string;
  status: 'sending' | 'failed';
  error?: string;
}

export interface CommentState {
  items: Comment[];
  nextCursor: string | null;
  pending: PendingComment[];
  reloadRequests: number;
}

export const initialCommentState: CommentState = {
  items: [],
  nextCursor: null,
  pending: [],
  reloadRequests: 0,
};

/** Mới nhất trước: trả về số âm nếu a phải đứng trước b. */
function compareNewestFirst(a: Pick<Comment, 'id' | 'createdAt'>, b: Pick<Comment, 'id' | 'createdAt'>): number {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return tb - ta;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

function insertSorted(items: Comment[], comment: Comment): Comment[] {
  const index = items.findIndex((item) => compareNewestFirst(comment, item) < 0);
  if (index === -1) return [...items, comment];
  return [...items.slice(0, index), comment, ...items.slice(index)];
}

/** Thêm một bình luận đã lưu, bỏ bản tạm cùng clientId nếu có. */
export function addComment(state: CommentState, comment: Comment): CommentState {
  const pending = state.pending.filter((p) => p.clientId !== comment.clientId || comment.clientId === null);
  const alreadyListed = state.items.some((item) => item.id === comment.id);
  if (alreadyListed) {
    return pending.length === state.pending.length ? state : { ...state, pending };
  }
  return { ...state, items: insertSorted(state.items, comment), pending };
}

/** Thay bình luận đã có, không chèn thêm nếu chưa nằm trong danh sách. */
export function replaceComment(state: CommentState, comment: Comment): CommentState {
  const index = state.items.findIndex((item) => item.id === comment.id);
  if (index === -1) return state;
  const current = state.items[index];
  if (current.content === comment.content && current.editedAt === comment.editedAt) return state;
  const items = state.items.slice();
  items[index] = comment;
  return { ...state, items };
}

/**
 * Bỏ bình luận khỏi danh sách.
 * Cursor chứa (createdAt, id) nên vẫn hợp lệ khi bản ghi mốc bị xóa.
 */
export function removeComment(state: CommentState, commentId: string): CommentState {
  if (!state.items.some((item) => item.id === commentId)) return state;

  const items = state.items.filter((item) => item.id !== commentId);
  return { ...state, items };
}

/** Nối một trang cũ hơn, bỏ bình luận trùng ID. */
export function appendPage(state: CommentState, page: Paginated<Comment>): CommentState {
  const known = new Set(state.items.map((item) => item.id));
  const fresh = page.items.filter((item) => !known.has(item.id));
  const items = fresh.length === 0 ? state.items : [...state.items, ...fresh];
  if (items === state.items && page.nextCursor === state.nextCursor) return state;
  return { ...state, items, nextCursor: page.nextCursor };
}

/**
 * Áp trang đầu mới sau reconnect, giữ những bình luận cũ đã tải.
 * Cursor opaque được giữ nguyên nếu các trang cũ và trang mới còn liền mạch.
 */
export function replaceFirstPage(
  state: CommentState,
  page: Paginated<Comment>,
  options: { resetCursor?: boolean } = {},
): CommentState {
  const pageIds = new Set(page.items.map((item) => item.id));
  const first = page.items[0];
  const last = page.items[page.items.length - 1];

  const kept = state.items.filter((item) => {
    if (pageIds.has(item.id)) return false;
    if (!first) return true;
    if (compareNewestFirst(item, first) < 0) return true;
    return page.nextCursor !== null && compareNewestFirst(item, last) > 0;
  });

  const items = [...page.items, ...kept].sort(compareNewestFirst);

  let nextCursor = page.nextCursor;
  const hasOlderKept = last !== undefined && kept.some((item) => compareNewestFirst(item, last) > 0);
  const overlapsPage = state.items.some((item) => pageIds.has(item.id));

  if (hasOlderKept && overlapsPage && !options.resetCursor) {
    nextCursor = state.nextCursor;
  }

  const sameAsBefore =
    items.length === state.items.length &&
    items.every(
      (item, i) =>
        item.id === state.items[i].id &&
        item.content === state.items[i].content &&
        item.editedAt === state.items[i].editedAt,
    ) &&
    nextCursor === state.nextCursor;

  if (sameAsBefore) return state;
  return { ...state, items, nextCursor };
}

/** Thêm bản tạm khi bấm Gửi. */
export function addPending(state: CommentState, pending: PendingComment): CommentState {
  if (state.pending.some((p) => p.clientId === pending.clientId)) return state;
  return { ...state, pending: [pending, ...state.pending] };
}

/** Đổi trạng thái đang gửi / gửi lỗi. */
export function setPendingStatus(
  state: CommentState,
  clientId: string,
  status: PendingComment['status'],
): CommentState {
  const index = state.pending.findIndex((p) => p.clientId === clientId);
  if (index === -1 || state.pending[index].status === status) return state;

  const pending = state.pending.slice();
  const updated: PendingComment = { ...pending[index], status };
  delete updated.error;
  pending[index] = updated;

  return { ...state, pending };
}

/** Bản tạm gặp lỗi không thể thử lại. */
export function setPendingError(state: CommentState, clientId: string, error: string): CommentState {
  const index = state.pending.findIndex((p) => p.clientId === clientId);
  if (index === -1) return state;

  const pending = state.pending.slice();
  pending[index] = { ...pending[index], status: 'failed', error };
  return { ...state, pending };
}

/** Xóa bản tạm đã gửi hoặc bị hủy. */
export function removePending(state: CommentState, clientId: string): CommentState {
  if (!state.pending.some((p) => p.clientId === clientId)) return state;
  return { ...state, pending: state.pending.filter((p) => p.clientId !== clientId) };
}
