/*
 * Lịch sử hoạt động của một dự án (hoặc của MỘT thẻ khi có `taskId`): trang đầu, "Xem thêm" và log realtime.
 * Hook giả định được dựng lại khi đổi dự án / đổi thẻ (ActivityFeed được key theo projectId, TaskDetail theo taskId).
 *
 * Tải lười: chưa làm gì cho tới khi `active` lần đầu thành true (`hasStarted`), để mở chi tiết thẻ hay khung phụ mà
 * chưa bấm tab Hoạt động thì không có request nào. Từ lúc bắt đầu, hook KHÔNG dừng nữa kể cả khi tab bị ẩn.
 *
 * Realtime:
 *   - Listener `activity:created` gắn NGAY khi bắt đầu tải lần đầu, không đợi tải xong: log phát sinh trong lúc request
 *     trang đầu còn bay không bị lỡ. Kết quả gộp theo `id` (không ghi đè), nên log nằm cả trong trang đầu lẫn sự kiện
 *     chỉ hiện một lần. Server phát cho cả phòng dự án, kể cả người vừa thao tác.
 *   - Lọc bắt buộc: chỉ nhận log của đúng dự án (`projectId`); có `taskId` thì chỉ nhận log của thẻ đó
 *     (`entityType === 'task' && entityId === taskId`: bình luận và checklist cũng ghi theo thẻ).
 *   - `connect` (nối lại sau khi mất mạng) hoặc `roomJoinSeq` tăng (vừa vào xong phòng dự án, trang đầu có thể đã được
 *     tải trước đó và lỡ sự kiện) → tải lại trang đầu, gộp bằng replaceFirstActivityPage.
 *
 * Request: mỗi lần tải trang đầu / "Xem thêm" có AbortController. Tải lại trang đầu hủy "Xem thêm" đang chạy (cursor của
 * nó có thể đã cũ); request cũ về muộn bị bỏ nhờ số thứ tự `firstSeqRef`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { listActivity } from '../api/activity';
import { socket } from '../realtime/socket';
import type { ActivityLog } from '../types';
import {
  appendActivityPage,
  initialActivityState,
  prependActivity,
  replaceFirstActivityPage,
  type ActivityState,
} from '../utils/activityState';

/** Số log mỗi trang (server mặc định 30, tối đa 100). */
export const ACTIVITY_PAGE_SIZE = 30;

interface UseActivityOptions {
  projectId: string;
  /** Chỉ lấy lịch sử của thẻ này */
  taskId?: string;
  /** Tab / vùng hiển thị đã được mở (lần đầu thành true thì bắt đầu tải) */
  active: boolean;
  /** Tăng mỗi khi socket vừa vào xong phòng dự án (useBoardRealtime) */
  roomJoinSeq: number;
}

export interface ActivityApi {
  items: ActivityLog[];
  nextCursor: string | null;
  /** Đang tải trang đầu lần đầu (các lần tải lại sau đó không nháy, giữ danh sách cũ) */
  loading: boolean;
  /** Lỗi tải trang đầu lần đầu; null khi không có */
  error: unknown | null;
  loadingMore: boolean;
  loadMoreError: unknown | null;
  /** Thử lại sau lỗi tải trang đầu */
  reload: () => void;
  loadMore: () => void;
}

export function useActivity({ projectId, taskId, active, roomJoinSeq }: UseActivityOptions): ActivityApi {
  const [state, setState] = useState<ActivityState>(initialActivityState);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<unknown | null>(null);

  // Bắt đầu một lần, không bao giờ tắt lại (đổi state ngay lúc render là cách React khuyến nghị cho state dẫn xuất)
  const [hasStarted, setHasStarted] = useState(active);
  if (active && !hasStarted) setHasStarted(true);

  // ---------- Trang đầu ----------
  const firstAbortRef = useRef<AbortController | null>(null);
  const firstSeqRef = useRef(0);
  const moreAbortRef = useRef<AbortController | null>(null);
  const loadedRef = useRef(false);

  const loadFirstPage = useCallback(() => {
    firstAbortRef.current?.abort();
    // "Xem thêm" đang chạy dùng cursor của danh sách cũ: hủy. Cờ loadingMore tự tắt trong `finally` của loadMore.
    moreAbortRef.current?.abort();
    const controller = new AbortController();
    firstAbortRef.current = controller;
    const seq = ++firstSeqRef.current;
    listActivity(projectId, { taskId, limit: ACTIVITY_PAGE_SIZE, signal: controller.signal })
      .then((page) => {
        if (controller.signal.aborted || seq !== firstSeqRef.current) return;
        // Hủy cả "Xem thêm" vừa bấm trong lúc trang đầu đang bay (dùng cursor cũ) để tránh chèn khoảng trống
        moreAbortRef.current?.abort();
        setState((prev) => replaceFirstActivityPage(prev, page));
        loadedRef.current = true;
        setLoaded(true);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || seq !== firstSeqRef.current) return;
        // Đã có danh sách rồi mà tải lại lỗi thì giữ danh sách cũ, không báo lỗi toàn khung
        if (!loadedRef.current) setError(err);
      });
  }, [projectId, taskId]);

  // Bắt đầu: gắn listener TRƯỚC khi tải, rồi tải trang đầu. Cleanup hủy mọi thứ khi rời trang / đổi dự án.
  useEffect(() => {
    if (!hasStarted) return;

    const onCreated = (log: ActivityLog) => {
      if (log?.projectId !== projectId) return;
      if (taskId !== undefined && !(log.entityType === 'task' && log.entityId === taskId)) return;
      setState((prev) => prependActivity(prev, log));
    };
    // Có thể đã lỡ log trong lúc mất kết nối
    const onConnect = () => loadFirstPage();

    socket.on('activity:created', onCreated);
    socket.on('connect', onConnect);
    loadFirstPage();

    return () => {
      socket.off('activity:created', onCreated);
      socket.off('connect', onConnect);
      firstAbortRef.current?.abort();
      moreAbortRef.current?.abort();
    };
  }, [hasStarted, projectId, taskId, loadFirstPage]);

  // Vừa vào (hoặc vào lại) phòng dự án xong → tải lại trang đầu. Bỏ qua giá trị lúc mount; chưa bắt đầu thì lần tải
  // đầu sẽ lấy dữ liệu mới nhất rồi nên không cần.
  const seenJoinSeqRef = useRef(roomJoinSeq);
  useEffect(() => {
    if (seenJoinSeqRef.current === roomJoinSeq) return;
    seenJoinSeqRef.current = roomJoinSeq;
    if (hasStarted) loadFirstPage();
  }, [roomJoinSeq, hasStarted, loadFirstPage]);

  // ---------- Xem thêm ----------
  const loadingMoreRef = useRef(false);
  const cursor = state.nextCursor;
  const loadMore = useCallback(() => {
    if (loadingMoreRef.current || !cursor) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    moreAbortRef.current?.abort();
    const controller = new AbortController();
    moreAbortRef.current = controller;
    const startFirstSeq = firstSeqRef.current;
    listActivity(projectId, { taskId, limit: ACTIVITY_PAGE_SIZE, cursor, signal: controller.signal })
      .then((page) => {
        if (controller.signal.aborted || startFirstSeq !== firstSeqRef.current) return;
        setState((prev) => appendActivityPage(prev, page));
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoadMoreError(err);
      })
      .finally(() => {
        // Chỉ request hiện hành mới tắt cờ: request bị hủy bởi lần tải lại cũng đi qua đây
        if (moreAbortRef.current === controller) {
          moreAbortRef.current = null;
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
      });
  }, [projectId, taskId, cursor]);

  return {
    items: state.items,
    nextCursor: state.nextCursor,
    loading: hasStarted && !loaded && error === null,
    error,
    loadingMore,
    loadMoreError,
    reload: () => {
      setError(null);
      loadFirstPage();
    },
    loadMore,
  };
}
