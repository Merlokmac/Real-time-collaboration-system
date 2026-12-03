/*
 * Hàm thuần cho danh sách bình luận của MỘT thẻ (state của useTaskComments).
 *
 * Bình luận đến từ hai nguồn: phản hồi API (người gửi tự thêm) và sự kiện socket (người khác, hoặc bản sao lỗi).
 * Server loại socket của người thao tác nên thường không có sự kiện cho chính mình, nhưng vẫn có thể đến cả hai.
 * Vì vậy MỌI hàm dưới đây idempotent: áp lại cùng một dữ liệu cho cùng kết quả, và trả về NGUYÊN object state
 * khi không có gì đổi (để React không render lại vô ích).
 *
 * Thứ tự hiển thị: mới nhất trước (createdAt giảm dần, rồi id giảm dần khi trùng thời gian), khớp với server.
 *
 * Bình luận đang gửi (`pending`) không có id server; khớp với bản đã lưu bằng `clientId` (cùng một UUID do client
 * sinh, gửi lại vẫn là UUID đó).
 */
import type { Comment, Paginated } from '../types';

/** Bình luận đang gửi hoặc gửi lỗi, chưa có id của server. */
export interface PendingComment {
  clientId: string;
  content: string;
  /** 'sending': đang chờ API; 'failed': lỗi mạng/5xx/408/429 (thử lại được) hoặc `error` (không thử lại được) */
  status: 'sending' | 'failed';
  /**
   * Chỉ có khi lỗi KHÔNG thể thử lại (404 thẻ đã bị xóa, 403 mất quyền...): bấm "Gửi lại" vô ích nên chỉ còn nút Hủy.
   * Bản tạm vẫn được giữ để người dùng còn chữ mà chép đi (xảy ra khi bấm "Gửi lại" sau lỗi mạng, lúc ô soạn
   * không còn giữ chữ nữa).
   */
  error?: string;
}

export interface CommentState {
  /** Bình luận đã lưu trên server, mới nhất trước */
  items: Comment[];
  /** Cursor để tải trang cũ hơn; null = đã hết */
  nextCursor: string | null;
  /** Bình luận của chính người dùng đang gửi (hiện ở đầu danh sách) */
  pending: PendingComment[];
  /**
   * Số lần danh sách bị xóa HẾT trong lúc vẫn còn trang cũ hơn trên server (xem removeComment). Không còn bình luận nào
   * làm mốc cursor nên phải tải lại trang đầu: hook đưa số này vào khóa request, mỗi lần tăng là một lần tải lại. Dùng
   * bộ đếm (chỉ tăng) thay vì cờ true/false để khỏi cần một effect "đọc cờ rồi tắt" (setState trong effect gây render
   * lặp). Không được chỉ đặt nextCursor = null: các bình luận cũ hơn sẽ biến mất khỏi giao diện dù vẫn còn trên server.
   */
  reloadRequests: number;
}

export const initialCommentState: CommentState = { items: [], nextCursor: null, pending: [], reloadRequests: 0 };

/** Mới nhất trước: trả về số âm nếu `a` phải đứng trước `b`. */
function compareNewestFirst(a: Pick<Comment, 'id' | 'createdAt'>, b: Pick<Comment, 'id' | 'createdAt'>): number {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (ta !== tb) return tb - ta;
  // Trùng thời gian (hiếm): so id để thứ tự ổn định, khớp `id desc` của server
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/** Chèn bình luận vào đúng vị trí theo thứ tự mới nhất trước. */
function insertSorted(items: Comment[], comment: Comment): Comment[] {
  const index = items.findIndex((item) => compareNewestFirst(comment, item) < 0);
  if (index === -1) return [...items, comment];
  return [...items.slice(0, index), comment, ...items.slice(index)];
}

/**
 * Thêm một bình luận đã lưu (từ phản hồi API hoặc sự kiện `comment:created`).
 * - Nếu còn bản tạm cùng `clientId` thì bỏ bản tạm (bản thật đã về).
 * - Nếu đã có cùng `id` trong danh sách thì không thêm lần nữa.
 */
export function addComment(state: CommentState, comment: Comment): CommentState {
  const pending = state.pending.filter((p) => p.clientId !== comment.clientId || comment.clientId === null);
  const alreadyListed = state.items.some((item) => item.id === comment.id);
  if (alreadyListed) {
    return pending.length === state.pending.length ? state : { ...state, pending };
  }
  return { ...state, items: insertSorted(state.items, comment), pending };
}

/**
 * Thay bình luận đã có (sự kiện `comment:updated`, hoặc phản hồi PATCH). Không thêm bình luận mới:
 * bình luận không nằm trong các trang đã tải thì bỏ qua (khi tải tới nó sẽ có bản mới nhất).
 */
export function replaceComment(state: CommentState, comment: Comment): CommentState {
  const index = state.items.findIndex((item) => item.id === comment.id);
  if (index === -1) return state;
  const current = state.items[index];
  // Cùng nội dung và cùng thời điểm sửa thì coi như đã áp, không tạo mảng mới
  if (current.content === comment.content && current.editedAt === comment.editedAt) return state;
  const items = state.items.slice();
  items[index] = comment;
  return { ...state, items };
}

/**
 * Bỏ bình luận khỏi danh sách (sự kiện `comment:deleted`, hoặc sau khi xóa thành công).
 *
 * `nextCursor` là id của bình luận CUỐI trang đã tải (server: `nextCursor = items[last].id`). Nếu chính bình luận đó bị
 * xóa thì cursor trỏ vào bản ghi không còn nữa: Prisma `cursor: { id }` không tìm thấy mốc nên trả trang rỗng hoặc lỗi,
 * và "Xem thêm" làm mất các bình luận cũ hơn. Cách xử lý:
 *   - Còn bình luận khác → dời cursor sang bình luận cuối CÒN LẠI (cùng vị trí trong dòng thời gian nên trang kế tiếp
 *     không đổi).
 *   - Vừa xóa HẾT mà còn trang cũ hơn (cursor cũ khác null) → không còn mốc nào để dời: tăng `reloadRequests` để hook
 *     tải lại trang đầu. Trong lúc chờ, ẩn "Xem thêm" (cursor = null) để không gửi cursor đã chết.
 */
export function removeComment(state: CommentState, commentId: string): CommentState {
  if (!state.items.some((item) => item.id === commentId)) return state;
  const items = state.items.filter((item) => item.id !== commentId);
  if (items.length === 0 && state.nextCursor !== null) {
    return { ...state, items, nextCursor: null, reloadRequests: state.reloadRequests + 1 };
  }
  const nextCursor = state.nextCursor === commentId ? items[items.length - 1].id : state.nextCursor;
  return { ...state, items, nextCursor };
}

/**
 * Nối một trang CŨ HƠN (bấm "Xem thêm"): bình luận trùng id bị bỏ, cursor lấy từ trang vừa tải.
 * Trang rỗng vẫn cập nhật nextCursor (server trả null là hết).
 */
export function appendPage(state: CommentState, page: Paginated<Comment>): CommentState {
  const known = new Set(state.items.map((item) => item.id));
  const fresh = page.items.filter((item) => !known.has(item.id));
  const items = fresh.length === 0 ? state.items : [...state.items, ...fresh];
  if (items === state.items && page.nextCursor === state.nextCursor) return state;
  return { ...state, items, nextCursor: page.nextCursor };
}

/**
 * Áp TRANG ĐẦU vừa tải lại (sau khi kết nối lại, để bù sự kiện đã lỡ). Giữ các trang cũ đã tải.
 *
 * Trang đầu là ảnh chụp mới nhất của DB. Với mỗi bình luận đang có trong state, và KHÔNG nằm trong trang đầu:
 * - Mới hơn bình luận đầu trang: giữ. Đây thường là bình luận đến qua socket trong lúc chờ phản hồi (ảnh chụp
 *   có thể đã cũ hơn), nên không được làm mất.
 * - Nằm trong khoảng từ đầu trang đến cuối trang: đã bị xóa trong lúc mất kết nối → bỏ.
 * - Cũ hơn bình luận cuối trang (đã "Xem thêm"): giữ, nhưng chỉ khi trang đầu còn trang sau (`nextCursor` khác
 *   null). Nếu trang đầu là trang cuối thì không còn gì cũ hơn.
 * Trang đầu rỗng: giữ mọi bình luận hiện có. Không có mốc nào để phân biệt bình luận vừa đến qua socket với bình luận
 * đã bị xóa khi mất kết nối, và yêu cầu là không làm mất bình luận đã lỡ, nên chọn giữ. Hệ quả: bình luận đã xóa lúc
 * mất kết nối có thể còn hiện đến khi tải lại trang (hiếm: trang rỗng nghĩa là thẻ không còn bình luận nào).
 * Trường hợp còn sót khác: bình luận cũ (đã "Xem thêm") bị xóa trong lúc mất kết nối vẫn hiện đến khi tải lại trang.
 *
 * `options.resetCursor` (dùng khi "Xem thêm" nhận trang rỗng, tức mốc cursor đã bị xóa): BỎ QUA việc giữ cursor cũ và luôn
 * dùng `page.nextCursor` của server. Lúc đó `state.nextCursor` đã bị trang rỗng ghi thành null (hoặc còn trỏ vào mốc đã
 * chết), giữ nó sẽ làm nút "Xem thêm" biến mất cùng các bình luận cũ hơn. Dùng cuối trang đầu làm mốc thì "Xem thêm" tải
 * lại các trang đã có (bỏ trùng theo id) rồi đi tiếp qua chỗ bị xóa, không lặp trang rỗng.
 *
 * Cursor ("Xem thêm"): nếu state còn giữ bình luận cũ hơn cuối trang đầu, trang đầu mới LIỀN MẠCH với các trang đã tải
 * (có ít nhất một bình luận chung, nên không hở khoảng nào) thì GIỮ `state.nextCursor` (mốc ở bình luận cũ nhất đã tải),
 * để "Xem thêm" không tải lặp các trang đang có trên màn hình; `state.nextCursor = null` (đã tải hết) cũng giữ null.
 * Nếu trang đầu không có bình luận nào chung với state (có hơn một trang bình luận mới đến lúc mất kết nối) thì giữa trang
 * đầu và phần cũ có thể còn bình luận chưa tải: dùng `page.nextCursor` (cuối trang đầu), "Xem thêm" sẽ lấp khoảng hở
 * rồi bỏ trùng. Còn lại (không giữ bình luận cũ nào) cũng dùng `page.nextCursor`.
 *
 * `pending` không đổi: bình luận đang gửi dở vẫn được giữ và khớp khi API trả về.
 * Kết quả luôn sắp lại theo thứ tự mới nhất trước, nên áp hai lần cho cùng một trang cho cùng kết quả.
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
    if (pageIds.has(item.id)) return false; // trang đầu đã có bản mới hơn
    if (!first) return true; // trang rỗng: giữ tất cả (xem ghi chú trên)
    if (compareNewestFirst(item, first) < 0) return true; // mới hơn đầu trang
    return page.nextCursor !== null && compareNewestFirst(item, last) > 0; // cũ hơn cuối trang, còn trang sau
  });
  const items = [...page.items, ...kept].sort(compareNewestFirst);

  let nextCursor = page.nextCursor;
  const hasOlderKept = last !== undefined && kept.some((item) => compareNewestFirst(item, last) > 0);
  const overlapsPage = state.items.some((item) => pageIds.has(item.id));
  if (hasOlderKept && overlapsPage && !options.resetCursor) {
    // Mốc cũ phải còn là một bình luận trong danh sách; nếu không (hiếm) thì dùng bình luận cũ nhất đang có
    const stillListed = state.nextCursor !== null && items.some((item) => item.id === state.nextCursor);
    nextCursor = state.nextCursor === null ? null : stillListed ? state.nextCursor : items[items.length - 1].id;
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

/** Thêm bản tạm khi bấm Gửi (trạng thái 'sending'). Đã có cùng clientId thì không thêm lần nữa. */
export function addPending(state: CommentState, pending: PendingComment): CommentState {
  if (state.pending.some((p) => p.clientId === pending.clientId)) return state;
  return { ...state, pending: [pending, ...state.pending] };
}

/** Đổi trạng thái của bản tạm (sending → failed khi lỗi, failed → sending khi bấm Gửi lại). */
export function setPendingStatus(state: CommentState, clientId: string, status: PendingComment['status']): CommentState {
  const index = state.pending.findIndex((p) => p.clientId === clientId);
  if (index === -1 || state.pending[index].status === status) return state;
  const pending = state.pending.slice();
  // Đổi trạng thái (thường là bấm Gửi lại) thì lỗi cũ không còn đúng
  const updated: PendingComment = { ...pending[index], status };
  delete updated.error;
  pending[index] = updated;
  return { ...state, pending };
}

/** Bản tạm gặp lỗi KHÔNG thể thử lại: giữ lại ở trạng thái 'failed' kèm thông báo, chỉ còn nút Hủy. */
export function setPendingError(state: CommentState, clientId: string, error: string): CommentState {
  const index = state.pending.findIndex((p) => p.clientId === clientId);
  if (index === -1) return state;
  const pending = state.pending.slice();
  pending[index] = { ...pending[index], status: 'failed', error };
  return { ...state, pending };
}

/** Bỏ bản tạm (người dùng bấm Hủy, hoặc không cần nữa). */
export function removePending(state: CommentState, clientId: string): CommentState {
  if (!state.pending.some((p) => p.clientId === clientId)) return state;
  return { ...state, pending: state.pending.filter((p) => p.clientId !== clientId) };
}
