/*
 * Trạng thái bình luận của MỘT thẻ đang mở trong chi tiết thẻ (đọc, "Xem thêm", gửi, sửa, xóa).
 *
 * - Mọi thay đổi state đi qua hàm thuần trong utils/commentState.ts, nên áp lại cùng dữ liệu (từ API lẫn socket) không sai.
 * - Gửi: mỗi lần bấm Gửi sinh một `clientId` (UUID) và GIỮ NGUYÊN nó cho mọi lần gửi lại của cùng bình luận.
 *   Server thấy trùng (authorId, clientId) thì trả bản đã lưu (200) thay vì tạo bản thứ hai. Nhờ đó mất mạng rồi bấm
 *   "Gửi lại" không bao giờ tạo bình luận trùng, dù lần trước thực ra đã lưu xong nhưng phản hồi bị mất.
 * - Kết quả state gắn với `scope` = projectId + taskId. Mọi request và sự kiện chỉ được áp khi thẻ vẫn là thẻ đó,
 *   để kết quả về muộn của thẻ cũ không lẫn vào thẻ mới.
 *
 * Realtime (sự kiện comment:* của socket) nằm trong hook riêng (useTaskCommentsRealtime), gọi các hàm
 * applyCreated / applyUpdated / applyDeleted trả về từ đây.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getErrorMessage } from '../api/client';
import { createComment, deleteComment, listComments, updateComment } from '../api/comments';
import type { Comment } from '../types';
import {
  addComment,
  addPending,
  appendPage,
  initialCommentState,
  removeComment,
  removePending,
  replaceComment,
  replaceFirstPage,
  setPendingError,
  setPendingStatus,
  type CommentState,
} from '../utils/commentState';

/** Số bình luận mỗi trang (server mặc định 30, tối đa 100). */
export const COMMENT_PAGE_SIZE = 30;

type LoadState = { key: string; error: unknown | null };
type DataState = { scope: string; state: CommentState };

/** Thông báo khi server trả 404 lúc gửi bình luận: thẻ đã bị xóa, hoặc mình không còn là thành viên (cả hai đều là 404). */
export const TASK_GONE_MESSAGE = 'Công việc đã bị xóa hoặc bạn không còn quyền.';

/**
 * Lỗi thử lại có thể thành công: mất mạng (status 0), server lỗi (>= 500), hết giờ (408), quá nhiều request (429).
 * Mọi lỗi còn lại (400 không hợp lệ, 403 không có quyền, 404 thẻ đã mất...) gửi lại bao nhiêu lần cũng thế, nên không
 * được giữ bản tạm ở "Gửi lại" (sẽ kẹt mãi). Lỗi không phải ApiError (hiếm) coi như thử lại được.
 */
function isRetryable(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.status === 0 || err.status >= 500 || err.status === 408 || err.status === 429;
}

interface UseTaskCommentsOptions {
  /** Server trả 404 khi gửi bình luận: thẻ không còn (để chi tiết thẻ báo và bỏ thẻ khỏi bảng) */
  onTaskGone?: () => void;
}

export interface TaskCommentsApi {
  items: Comment[];
  nextCursor: string | null;
  pending: CommentState['pending'];
  /** Đang tải trang đầu (lần đầu hoặc sau khi kết nối lại) */
  loading: boolean;
  /** Lỗi tải trang đầu; null khi không có */
  loadError: unknown | null;
  loadingMore: boolean;
  loadMoreError: unknown | null;
  /**
   * Tải lại trang đầu và giữ các trang cũ (dùng khi kết nối lại). `resetCursor`: dùng cursor của trang đầu thay vì giữ
   * cursor đang có (khi cursor đang có đã chết, xem replaceFirstPage).
   */
  reloadFirstPage: (options?: { resetCursor?: boolean }) => void;
  loadMore: () => void;
  /**
   * Gửi bình luận mới. Lỗi không thử lại được (400 trống/quá dài, 403, 404 thẻ đã xóa) ném ra cho ô soạn: chữ được
   * giữ lại trong ô; lỗi thử lại được (mất mạng, 5xx, 408, 429) hiện ở bản tạm "Chưa gửi được".
   */
  send: (content: string) => Promise<void>;
  /** Gửi lại bản tạm đang lỗi, với đúng clientId cũ. */
  retry: (clientId: string) => void;
  /** Bỏ bản tạm đang lỗi (không gọi API). */
  cancelPending: (clientId: string) => void;
  /** Sửa nội dung (chỉ tác giả). Lỗi ném ra cho nơi gọi hiển thị. */
  edit: (commentId: string, content: string) => Promise<void>;
  /** Xóa bình luận (tác giả hoặc chủ dự án). Lỗi ném ra cho nơi gọi hiển thị. */
  remove: (commentId: string) => Promise<void>;
  /** Áp sự kiện realtime (hoặc kết quả đã biết) vào state của thẻ này */
  applyCreated: (comment: Comment) => void;
  applyUpdated: (comment: Comment) => void;
  applyDeleted: (commentId: string) => void;
}

export function useTaskComments(projectId: string, taskId: string, options: UseTaskCommentsOptions = {}): TaskCommentsApi {
  const scope = `${projectId}/${taskId}`;
  // Callback mới nhất qua ref để các hàm bên dưới không đổi identity mỗi lần cha render
  const onTaskGoneRef = useRef(options.onTaskGone);
  useEffect(() => {
    onTaskGoneRef.current = options.onTaskGone;
  });

  // Dữ liệu gắn với scope; khi đổi thẻ, dữ liệu của thẻ cũ không được coi là của thẻ mới
  const [data, setData] = useState<DataState>({ scope: '', state: initialCommentState });
  const state = data.scope === scope ? data.state : initialCommentState;

  // Thẻ đang hiển thị. Kết quả về muộn (request của thẻ cũ) chỉ được ghi khi scope còn là thẻ đó.
  const activeScopeRef = useRef(scope);
  useEffect(() => {
    activeScopeRef.current = scope;
  }, [scope]);

  /** Áp một thay đổi vào state của `target`, bỏ qua nếu người dùng đã chuyển sang thẻ khác. */
  const commit = useCallback((target: string, change: (prev: CommentState) => CommentState) => {
    if (activeScopeRef.current !== target) return;
    setData((prev) => {
      const base = prev.scope === target ? prev.state : initialCommentState;
      return { scope: target, state: change(base) };
    });
  }, []);

  // ---------- Tải trang đầu ----------
  const [reloadKey, setReloadKey] = useState(0);
  const [load, setLoad] = useState<LoadState | null>(null);
  // `state.reloadRequests` tăng khi danh sách vừa bị xóa hết mà còn trang cũ hơn (xem removeComment): khóa request đổi
  // nên effect dưới tự tải lại trang đầu để lấy cursor mới (không cần effect riêng đọc cờ rồi setState).
  const requestKey = `${scope}#${reloadKey}#${state.reloadRequests}`;
  // Lần tải lại tới phải bỏ cursor cũ (xem reloadFirstPage). Giữ trong ref cho tới khi một request THỰC SỰ áp xong:
  // request bị hủy giữa chừng (có lần tải lại khác chen vào) không được làm mất cờ.
  const resetCursorRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    const target = scope;
    const key = requestKey;
    const resetCursor = resetCursorRef.current;
    listComments(projectId, taskId, { limit: COMMENT_PAGE_SIZE, signal: controller.signal })
      .then((page) => {
        commit(target, (prev) => replaceFirstPage(prev, page, { resetCursor }));
        if (resetCursor) resetCursorRef.current = false;
        setLoad({ key, error: null });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoad({ key, error: err });
      });
    return () => controller.abort();
  }, [projectId, taskId, scope, requestKey, commit]);

  const loading = load?.key !== requestKey;
  const loadError = loading ? null : (load?.error ?? null);

  const reloadFirstPage = useCallback((options?: { resetCursor?: boolean }) => {
    if (options?.resetCursor) resetCursorRef.current = true;
    setReloadKey((k) => k + 1);
  }, []);

  // ---------- Xem thêm ----------
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<unknown | null>(null);
  // Ref để chặn bấm đúp "Xem thêm" trước khi state kịp đổi
  const loadingMoreRef = useRef(false);

  const cursor = state.nextCursor;
  const hasItems = state.items.length > 0;
  const loadMore = useCallback(() => {
    if (loadingMoreRef.current || !cursor) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    const target = scope;
    listComments(projectId, taskId, { cursor, limit: COMMENT_PAGE_SIZE })
      .then((page) => {
        commit(target, (prev) => appendPage(prev, page));
        // Trang rỗng dù đang còn bình luận trên màn hình: cursor trỏ vào bản ghi vừa bị xóa (Prisma không tìm thấy mốc).
        // appendPage vừa đặt nextCursor = null; tải lại trang đầu với resetCursor để lấy lại cursor của server (nếu không,
        // replaceFirstPage giữ cursor null và nút "Xem thêm" cùng các bình luận cũ hơn biến mất). Chỉ một lần cho mỗi lần
        // bấm "Xem thêm", vì tải lại không tự gọi loadMore. Chỉ khi vẫn đang ở thẻ đó (như commit).
        if (page.items.length === 0 && hasItems && activeScopeRef.current === target) reloadFirstPage({ resetCursor: true });
      })
      .catch((err: unknown) => {
        if (activeScopeRef.current === target) setLoadMoreError(err);
      })
      .finally(() => {
        loadingMoreRef.current = false;
        if (activeScopeRef.current === target) setLoadingMore(false);
      });
  }, [projectId, taskId, scope, cursor, hasItems, commit, reloadFirstPage]);

  // ---------- Gửi, gửi lại, hủy bản tạm ----------

  /**
   * Gửi nội dung với một clientId cố định. Thành công: thêm bản thật (bỏ bản tạm cùng clientId).
   *
   * Lỗi THỬ LẠI ĐƯỢC (mất mạng, 5xx, 408, 429): giữ bản tạm ở 'failed' để người dùng bấm "Gửi lại".
   * Lỗi KHÔNG thử lại được (400 không hợp lệ, 403, 404...): gửi lại cũng vô ích nên không được giữ "Gửi lại" mãi.
   *   - Lần gửi đầu (`keepOnFatal = false`): bỏ bản tạm và ném lỗi; ô soạn khôi phục chữ và hiện thông báo.
   *   - Bấm "Gửi lại" (`keepOnFatal = true`): ô soạn đã trống nên chữ chỉ còn trong bản tạm → giữ bản tạm kèm thông
   *     báo lỗi (chỉ còn nút Hủy) để người dùng còn chép chữ đi.
   *   - 404: thẻ đã bị xóa (hoặc mình mất quyền) → báo `onTaskGone`; thông báo luôn là TASK_GONE_MESSAGE.
   */
  const deliver = useCallback(
    async (clientId: string, content: string, keepOnFatal: boolean) => {
      const target = scope;
      try {
        const comment = await createComment(projectId, taskId, content, clientId);
        commit(target, (prev) => addComment(prev, comment));
      } catch (err) {
        if (isRetryable(err)) {
          commit(target, (prev) => setPendingStatus(prev, clientId, 'failed'));
          return;
        }
        const taskGone = err instanceof ApiError && err.status === 404;
        const fatal = taskGone ? new ApiError(404, 'NOT_FOUND', TASK_GONE_MESSAGE) : err;
        if (taskGone && activeScopeRef.current === target) onTaskGoneRef.current?.();
        if (keepOnFatal) {
          commit(target, (prev) => setPendingError(prev, clientId, getErrorMessage(fatal)));
          return;
        }
        commit(target, (prev) => removePending(prev, clientId));
        throw fatal;
      }
    },
    [projectId, taskId, scope, commit],
  );

  const send = useCallback(
    async (content: string) => {
      const clientId = crypto.randomUUID();
      const target = scope;
      commit(target, (prev) => addPending(prev, { clientId, content, status: 'sending' }));
      await deliver(clientId, content, false);
    },
    [scope, commit, deliver],
  );

  const retry = useCallback(
    (clientId: string) => {
      // Nội dung lấy từ bản tạm; clientId giữ nguyên để server nhận ra nếu lần trước đã lưu
      const pending = state.pending.find((p) => p.clientId === clientId);
      if (!pending) return;
      commit(scope, (prev) => setPendingStatus(prev, clientId, 'sending'));
      // keepOnFatal: lỗi không thử lại được (404, 403...) thì giữ bản tạm kèm thông báo, không âm thầm làm mất chữ
      deliver(clientId, pending.content, true).catch(() => undefined);
    },
    [scope, state.pending, commit, deliver],
  );

  const cancelPending = useCallback(
    (clientId: string) => commit(scope, (prev) => removePending(prev, clientId)),
    [scope, commit],
  );

  // ---------- Sửa, xóa ----------

  const edit = useCallback(
    async (commentId: string, content: string) => {
      const target = scope;
      const comment = await updateComment(projectId, taskId, commentId, content);
      commit(target, (prev) => replaceComment(prev, comment));
    },
    [projectId, taskId, scope, commit],
  );

  const remove = useCallback(
    async (commentId: string) => {
      const target = scope;
      try {
        await deleteComment(projectId, taskId, commentId);
      } catch (err) {
        // 404: bình luận đã bị xóa (ví dụ bởi người khác) → coi như xóa xong
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      }
      commit(target, (prev) => removeComment(prev, commentId));
    },
    [projectId, taskId, scope, commit],
  );

  // ---------- Áp sự kiện realtime ----------

  const applyCreated = useCallback(
    (comment: Comment) => commit(scope, (prev) => addComment(prev, comment)),
    [scope, commit],
  );
  const applyUpdated = useCallback(
    (comment: Comment) => commit(scope, (prev) => replaceComment(prev, comment)),
    [scope, commit],
  );
  const applyDeleted = useCallback(
    (commentId: string) => commit(scope, (prev) => removeComment(prev, commentId)),
    [scope, commit],
  );

  return {
    items: state.items,
    nextCursor: state.nextCursor,
    pending: state.pending,
    loading,
    loadError,
    loadingMore,
    loadMoreError,
    reloadFirstPage,
    loadMore,
    send,
    retry,
    cancelPending,
    edit,
    remove,
    applyCreated,
    applyUpdated,
    applyDeleted,
  };
}
