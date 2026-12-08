/*
 * Quản lý thông báo của người dùng hiện tại: badge số chưa đọc, danh sách phân trang cursor,
 * bộ lọc Tất cả / Chưa đọc, đồng bộ realtime `notification:created` và đồng bộ đa tab.
 *
 * Hook giả định được key theo `user.id` (tại Header) nên đổi tài khoản sẽ unmount/mount lại sạch hoàn toàn.
 *
 * Luồng tải & tối ưu request:
 *   - Lúc mới mở app: chỉ gọi nhẹ `GET /notifications/unread-count` để hiện badge trên chuông, chưa tải danh sách.
 *   - Mỗi lần mở hộp thông báo (`open` false → true), đổi tab lọc hoặc `reloadRequests` tăng: gọi `loadFirstPage`.
 *     Lần đầu của mỗi bộ lọc hiện vòng quay; các lần làm mới nền sau đó giữ nguyên danh sách đang xem để không nháy.
 *   - Khi nhận `notification:created` lúc `loadFirstPage` đang bay: lưu vào hàng đợi `inflightCreatedRef` rồi phát lại
 *     lên kết quả vừa về để không bao giờ mất thông báo mới dù ảnh chụp DB cũ hơn một nhịp.
 *
 * Đồng bộ đa tab (server chưa phát sự kiện khi đọc/xóa ở tab khác):
 *   - Khi quay lại cửa sổ (`window focus` / `visibilitychange`, throttle 3 giây) hoặc socket `connect`:
 *     hộp đang mở → tải lại trang đầu (cập nhật cả danh sách lẫn `unreadCount`); hộp đang đóng → tải lại `unreadCount`.
 *
 * An toàn cursor & lỗi 404:
 *   - Xóa mục cuối trang hoặc đọc hết ở tab "Chưa đọc" khi còn trang sau (`nextCursor !== null`) → `removeNotification`
 *     tăng `reloadRequests`, hook tự tải lại trang đầu.
 *   - Bấm "Xem thêm" nhận trang rỗng trong khi danh sách còn mục (cursor bị xóa ở tab khác / cascade xóa thẻ) → tự gọi
 *     `loadFirstPage({ resetCursor: true })` tối đa 1 lần để phục hồi mượt.
 *   - Đọc/xóa gặp 404 → coi như đã bị xóa ở nơi khác: gỡ khỏi danh sách và đồng bộ lại `unreadCount`, không báo lỗi giả.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getErrorMessage } from '../api/client';
import {
  deleteNotification,
  getUnreadNotificationCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../api/notifications';
import { socket } from '../realtime/socket';
import type { NotificationItem } from '../types';
import {
  appendNotificationPage,
  initialNotificationState,
  markAllNotificationsReadLocal,
  markNotificationReadLocal,
  prependNotification,
  removeNotification,
  replaceFirstNotificationPage,
  type NotificationFilter,
  type NotificationState,
} from '../utils/notificationState';

/** Số thông báo mỗi trang (server mặc định 30, tối đa 100). */
export const NOTIFICATION_PAGE_SIZE = 30;
/** Khoảng nghỉ tối thiểu giữa hai lần đồng bộ khi focus / chuyển tab trình duyệt. */
const FOCUS_SYNC_THROTTLE_MS = 3000;

interface NotificationCreatedPayload {
  notification?: NotificationItem;
  unreadCount?: number;
}

export interface UseNotificationsOptions {
  /** Hộp thông báo có đang mở hay không */
  open: boolean;
}

export interface NotificationsApi {
  items: NotificationItem[];
  unreadCount: number;
  filter: NotificationFilter;
  setFilter: (next: NotificationFilter) => void;
  nextCursor: string | null;
  /** Đang tải trang đầu lần đầu của bộ lọc hiện tại */
  loading: boolean;
  /** Lỗi tải trang đầu khi chưa có dữ liệu của bộ lọc hiện tại */
  error: unknown | null;
  loadingMore: boolean;
  loadMoreError: unknown | null;
  /** Thông báo lỗi ngắn khi thao tác đọc/xóa thất bại */
  actionError: string | null;
  clearActionError: () => void;
  busyIds: ReadonlySet<string>;
  markingAll: boolean;
  reload: () => void;
  loadMore: () => void;
  markRead: (notificationId: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  remove: (notificationId: string) => Promise<void>;
}

export function useNotifications({ open }: UseNotificationsOptions): NotificationsApi {
  const [filter, setFilterState] = useState<NotificationFilter>('all');
  const [state, setState] = useState<NotificationState>(initialNotificationState);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadedFilter, setLoadedFilter] = useState<NotificationFilter | null>(null);
  const [error, setError] = useState<unknown | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<unknown | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [markingAll, setMarkingAll] = useState(false);

  const filterRef = useRef(filter);
  const openRef = useRef(open);
  const loadedFilterRef = useRef<NotificationFilter | null>(loadedFilter);
  const stateRef = useRef(state);
  const busyIdsRef = useRef(busyIds);
  const markingAllRef = useRef(markingAll);

  useEffect(() => {
    filterRef.current = filter;
  }, [filter]);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  useEffect(() => {
    loadedFilterRef.current = loadedFilter;
  }, [loadedFilter]);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  useEffect(() => {
    busyIdsRef.current = busyIds;
  }, [busyIds]);
  useEffect(() => {
    markingAllRef.current = markingAll;
  }, [markingAll]);

  const firstAbortRef = useRef<AbortController | null>(null);
  const firstSeqRef = useRef(0);
  const firstInflightRef = useRef(false);
  const inflightCreatedRef = useRef<NotificationItem[]>([]);
  const moreAbortRef = useRef<AbortController | null>(null);
  const loadingMoreRef = useRef(false);
  const emptyCursorRetriedRef = useRef(false);
  const countAbortRef = useRef<AbortController | null>(null);
  const countSeqRef = useRef(0);
  const lastFocusSyncRef = useRef(0);

  const setBusy = useCallback((id: string, busy: boolean) => {
    setBusyIds((prev) => {
      const has = prev.has(id);
      if (busy === has) return prev;
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const refreshUnreadCount = useCallback(() => {
    countAbortRef.current?.abort();
    const controller = new AbortController();
    countAbortRef.current = controller;
    const seq = ++countSeqRef.current;

    getUnreadNotificationCount({ signal: controller.signal })
      .then((count) => {
        if (controller.signal.aborted || seq !== countSeqRef.current) return;
        setUnreadCount(count);
      })
      .catch(() => {
        // Lỗi mạng thoáng qua không phá UI header; lần mở/focus/connect kế tiếp sẽ thử lại
      });
  }, []);

  const loadFirstPage = useCallback((opts: { targetFilter?: NotificationFilter; resetCursor?: boolean } = {}) => {
    const targetFilter = opts.targetFilter ?? filterRef.current;
    firstAbortRef.current?.abort();
    moreAbortRef.current?.abort();
    const controller = new AbortController();
    firstAbortRef.current = controller;
    const seq = ++firstSeqRef.current;
    firstInflightRef.current = true;
    inflightCreatedRef.current = [];
    emptyCursorRetriedRef.current = false;

    listNotifications({
      unread: targetFilter === 'unread',
      limit: NOTIFICATION_PAGE_SIZE,
      signal: controller.signal,
    })
      .then((page) => {
        if (controller.signal.aborted || seq !== firstSeqRef.current) return;
        firstInflightRef.current = false;
        moreAbortRef.current?.abort();
        const queued = inflightCreatedRef.current;
        inflightCreatedRef.current = [];

        setState((prev) => {
          let next = replaceFirstNotificationPage(prev, page, { resetCursor: opts.resetCursor });
          for (const item of queued) {
            next = prependNotification(next, item, targetFilter);
          }
          return next;
        });
        setUnreadCount(page.unreadCount);
        loadedFilterRef.current = targetFilter;
        setLoadedFilter(targetFilter);
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || seq !== firstSeqRef.current) return;
        firstInflightRef.current = false;
        inflightCreatedRef.current = [];
        if (loadedFilterRef.current !== targetFilter) {
          setError(err);
        }
      });
  }, []);

  // Lúc mount: lấy nhanh số chưa đọc và gắn lắng nghe realtime + đồng bộ đa tab
  useEffect(() => {
    refreshUnreadCount();

    const onCreated = (payload: NotificationCreatedPayload) => {
      if (typeof payload?.unreadCount === 'number') {
        setUnreadCount(payload.unreadCount);
      }
      const notification = payload?.notification;
      if (!notification) return;

      if (firstInflightRef.current) {
        inflightCreatedRef.current.push(notification);
      }
      if (loadedFilterRef.current === filterRef.current) {
        setState((prev) => prependNotification(prev, notification, filterRef.current));
      }
    };

    const syncNow = () => {
      if (openRef.current) loadFirstPage();
      else refreshUnreadCount();
    };

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < FOCUS_SYNC_THROTTLE_MS) return;
      lastFocusSyncRef.current = now;
      syncNow();
    };

    socket.on('notification:created', onCreated);
    socket.on('connect', syncNow);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      socket.off('notification:created', onCreated);
      socket.off('connect', syncNow);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      firstAbortRef.current?.abort();
      moreAbortRef.current?.abort();
      countAbortRef.current?.abort();
    };
  }, [refreshUnreadCount, loadFirstPage]);

  // Mỗi lần mở hộp thông báo, đổi bộ lọc hoặc bị gỡ hết trang (reloadRequests tăng) → tải lại trang đầu
  const reloadRequests = state.reloadRequests;
  useEffect(() => {
    if (!open) return;
    loadFirstPage({ targetFilter: filter });
  }, [open, filter, reloadRequests, loadFirstPage]);

  const setFilter = useCallback((next: NotificationFilter) => {
    if (next === filterRef.current) return;
    firstAbortRef.current?.abort();
    moreAbortRef.current?.abort();
    filterRef.current = next;
    loadedFilterRef.current = null;
    setFilterState(next);
    setLoadedFilter(null);
    setState(initialNotificationState);
    setError(null);
    setLoadMoreError(null);
    setActionError(null);
  }, []);

  const reload = useCallback(() => {
    setError(null);
    setActionError(null);
    loadFirstPage({ targetFilter: filterRef.current });
  }, [loadFirstPage]);

  const loadMore = useCallback(() => {
    const cursor = stateRef.current.nextCursor;
    if (!cursor || loadingMoreRef.current) return;

    moreAbortRef.current?.abort();
    const controller = new AbortController();
    moreAbortRef.current = controller;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(null);
    const activeFilter = filterRef.current;

    listNotifications({
      unread: activeFilter === 'unread',
      cursor,
      limit: NOTIFICATION_PAGE_SIZE,
      signal: controller.signal,
    })
      .then((page) => {
        if (controller.signal.aborted || activeFilter !== filterRef.current) return;
        setUnreadCount(page.unreadCount);
        // Cursor cũ có thể đã bị xóa ở tab khác / do xóa thẻ: thử phục hồi bằng trang đầu 1 lần
        if (page.items.length === 0 && stateRef.current.items.length > 0 && !emptyCursorRetriedRef.current) {
          emptyCursorRetriedRef.current = true;
          loadFirstPage({ targetFilter: activeFilter, resetCursor: true });
          return;
        }
        setState((prev) => appendNotificationPage(prev, page));
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadMoreError(err);
      })
      .finally(() => {
        if (moreAbortRef.current === controller) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
      });
  }, [loadFirstPage]);

  const markRead = useCallback(
    async (notificationId: string) => {
      if (busyIdsRef.current.has(notificationId)) return;
      const existing = stateRef.current.items.find((item) => item.id === notificationId);
      if (existing && existing.readAt !== null) return;

      const activeFilter = filterRef.current;
      const optimisticReadAt = new Date().toISOString();
      setBusy(notificationId, true);
      setActionError(null);

      // Cập nhật ngay trên giao diện để bấm mở thông báo thấy badge giảm tức thì
      if (existing) {
        setState((prev) => markNotificationReadLocal(prev, notificationId, optimisticReadAt, activeFilter));
        setUnreadCount((count) => Math.max(0, count - 1));
      }

      try {
        const updated = await markNotificationRead(notificationId);
        if (filterRef.current === 'all') {
          setState((prev) => ({
            ...prev,
            items: prev.items.map((item) => (item.id === updated.id ? updated : item)),
          }));
        }
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) {
          // Thông báo đã bị xóa ở nơi khác: gỡ sạch và đồng bộ lại số chưa đọc, không làm phiền người dùng
          setState((prev) => removeNotification(prev, notificationId));
          refreshUnreadCount();
          return;
        }
        setActionError(getErrorMessage(err));
        // Khôi phục lại từ server cho khớp trạng thái thật
        if (openRef.current) loadFirstPage();
        else refreshUnreadCount();
      } finally {
        setBusy(notificationId, false);
      }
    },
    [setBusy, refreshUnreadCount, loadFirstPage],
  );

  const markAllRead = useCallback(async () => {
    if (markingAllRef.current) return;
    if (unreadCount === 0 && !stateRef.current.items.some((item) => item.readAt === null)) return;

    markingAllRef.current = true;
    setMarkingAll(true);
    setActionError(null);
    try {
      await markAllNotificationsRead();
      const now = new Date().toISOString();
      setState((prev) => markAllNotificationsReadLocal(prev, now, filterRef.current));
      setUnreadCount(0);
    } catch (err: unknown) {
      setActionError(getErrorMessage(err));
    } finally {
      markingAllRef.current = false;
      setMarkingAll(false);
    }
  }, [unreadCount]);

  const remove = useCallback(
    async (notificationId: string) => {
      if (busyIdsRef.current.has(notificationId)) return;
      const wasUnread = stateRef.current.items.find((item) => item.id === notificationId)?.readAt === null;

      setBusy(notificationId, true);
      setActionError(null);
      try {
        await deleteNotification(notificationId);
        setState((prev) => removeNotification(prev, notificationId));
        if (wasUnread) {
          setUnreadCount((count) => Math.max(0, count - 1));
        }
      } catch (err: unknown) {
        if (err instanceof ApiError && err.status === 404) {
          setState((prev) => removeNotification(prev, notificationId));
          refreshUnreadCount();
          return;
        }
        setActionError(getErrorMessage(err));
      } finally {
        setBusy(notificationId, false);
      }
    },
    [setBusy, refreshUnreadCount],
  );

  const clearActionError = useCallback(() => setActionError(null), []);
  const loading = open && loadedFilter !== filter && error === null;

  return {
    items: state.items,
    unreadCount,
    filter,
    setFilter,
    nextCursor: state.nextCursor,
    loading,
    error,
    loadingMore,
    loadMoreError,
    actionError,
    clearActionError,
    busyIds,
    markingAll,
    reload,
    loadMore,
    markRead,
    markAllRead,
    remove,
  };
}
