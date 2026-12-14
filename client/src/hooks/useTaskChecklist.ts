/*
 * Quản lý danh sách việc cần làm (checklist) của MỘT thẻ: tải ban đầu, thêm/sửa/tick/đổi thứ tự/xóa,
 * đồng bộ realtime `checklist:updated`, chống stale response khi thao tác song song và phân biệt 404 mục vs thẻ.
 *
 * Vì sao cần 3 cờ đồng bộ (`socketEventWhileInFlightRef`, `hadOutOfOrderOrFailureRef`, `skippedSuccessDuringFlightRef`):
 *   - Backend trả full array `items` không có `version`/`seq`, và `updateItem` không gọi `lockTask`.
 *   - Nếu có sự kiện `checklist:updated` chen ngang lúc `inFlightCount > 0` (kể cả === 1), hoặc có 1 mutation
 *     thành công đã bị bỏ qua khi `inFlightCount > 0` rồi mutation khác lỗi sau, ta KHÔNG áp snapshot response cũ
 *     mà gọi `reload({ silent: true })` khi `inFlightCount` về 0 để hội tụ tuyệt đối với DB.
 *   - Riêng `toggleItem` dùng optimistic + rollback ĐÚNG 1 `itemId` khi lỗi để không xóa mất tick song song của mục khác.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addChecklistItem,
  deleteChecklistItem,
  getChecklist,
  moveChecklistItem,
  updateChecklistItem,
} from '../api/checklist';
import { ApiError, getErrorMessage } from '../api/client';
import type { ChecklistItem } from '../types';
import {
  sortChecklistItems,
  summarizeChecklist,
  toggleItemOptimistic,
  type ChecklistProgress,
} from '../utils/checklistState';

export interface UseTaskChecklistOptions {
  projectId: string;
  taskId: string;
  /** Gọi khi chắc chắn THẺ (hoặc quyền xem dự án) không còn nữa (404 từ GET/POST hoặc sau khi xác minh GET 404) */
  onTaskGone?: () => void;
}

export interface TaskChecklistApi {
  items: ChecklistItem[];
  progress: ChecklistProgress;
  /** Đang tải lần đầu (chưa có dữ liệu của thẻ hiện tại) */
  loading: boolean;
  /** Lỗi tải lần đầu */
  loadError: unknown | null;
  /** Lỗi thao tác (thêm/sửa/tick/xóa/di chuyển) */
  actionError: string | null;
  /** Thông báo nhẹ (ví dụ mục vừa bị người khác xóa) */
  notice: string | null;
  clearActionError: () => void;
  clearNotice: () => void;
  adding: boolean;
  reordering: boolean;
  busyItemIds: ReadonlySet<string>;
  reload: (opts?: { silent?: boolean }) => void;
  retryLoad: () => void;
  applySnapshot: (incoming: ChecklistItem[]) => void;
  /** Trả true nếu server tạo 201 thành công (UI chỉ xóa ô nhập sau khi trả true) */
  addItem: (content: string) => Promise<boolean>;
  toggleItem: (itemId: string) => Promise<void>;
  /** Trả true nếu server lưu 200 thành công */
  editItem: (itemId: string, content: string) => Promise<boolean>;
  moveItem: (itemId: string, direction: -1 | 1) => Promise<void>;
  /** Trả true nếu mục đã biến mất (xóa 200 hoặc 404 đã bị người khác xóa) */
  deleteItem: (itemId: string) => Promise<boolean>;
}

export function useTaskChecklist({ projectId, taskId, onTaskGone }: UseTaskChecklistOptions): TaskChecklistApi {
  const scope = `${projectId}/${taskId}`;
  const [items, setItems] = useState<ChecklistItem[]>([]);
  const [loadedScope, setLoadedScope] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<unknown | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [busyItemIds, setBusyItemIds] = useState<ReadonlySet<string>>(() => new Set());

  const activeScopeRef = useRef(scope);
  const itemsRef = useRef(items);
  const onTaskGoneRef = useRef(onTaskGone);
  const busyItemIdsRef = useRef(busyItemIds);

  useEffect(() => {
    activeScopeRef.current = scope;
  }, [scope]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  useEffect(() => {
    onTaskGoneRef.current = onTaskGone;
  }, [onTaskGone]);

  const loadControllerRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);
  const inFlightCountRef = useRef(0);
  const mutationSeqRef = useRef(0);
  const socketEventWhileInFlightRef = useRef(false);
  const hadOutOfOrderOrFailureRef = useRef(false);
  const skippedSuccessDuringFlightRef = useRef(false);
  const addingRef = useRef(false);
  const reorderingRef = useRef(false);

  const setItemBusy = useCallback((itemId: string, busy: boolean) => {
    // Cập nhật ref đồng bộ ngay lập tức để 2 thao tác gọi liên tiếp trong cùng frame không lọt qua guard
    const currentRef = busyItemIdsRef.current;
    if (currentRef.has(itemId) === busy) return;
    const nextRef = new Set(currentRef);
    if (busy) nextRef.add(itemId);
    else nextRef.delete(itemId);
    busyItemIdsRef.current = nextRef;
    setBusyItemIds(nextRef);
  }, []);

  const resetFlightFlags = useCallback(() => {
    socketEventWhileInFlightRef.current = false;
    hadOutOfOrderOrFailureRef.current = false;
    skippedSuccessDuringFlightRef.current = false;
  }, []);

  const reload = useCallback(
    (opts: { silent?: boolean } = {}) => {
      if (opts.silent && inFlightCountRef.current > 0) {
        // Không bắn GET cạnh tranh lúc mutation đang bay; đánh dấu để tự hội tụ DB ngay khi inFlightCount về 0
        socketEventWhileInFlightRef.current = true;
        return;
      }
      const requestScope = `${projectId}/${taskId}`;
      loadControllerRef.current?.abort();
      const controller = new AbortController();
      loadControllerRef.current = controller;
      const seq = ++loadSeqRef.current;

      getChecklist(projectId, taskId, { signal: controller.signal })
        .then((summary) => {
          if (controller.signal.aborted || seq !== loadSeqRef.current || activeScopeRef.current !== requestScope) {
            return;
          }
          setItems(sortChecklistItems(summary.items));
          setLoadedScope(requestScope);
          setLoadError(null);
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted || seq !== loadSeqRef.current || activeScopeRef.current !== requestScope) {
            return;
          }
          if (err instanceof ApiError && err.status === 404) {
            onTaskGoneRef.current?.();
            return;
          }
          if (!opts.silent) {
            setLoadError(err);
          }
        });
    },
    [projectId, taskId],
  );

  const retryLoad = useCallback(() => {
    setLoadError(null);
    reload();
  }, [reload]);

  // Tải checklist khi mở thẻ hoặc đổi sang thẻ khác
  useEffect(() => {
    inFlightCountRef.current = 0;
    resetFlightFlags();
    addingRef.current = false;
    reorderingRef.current = false;
    busyItemIdsRef.current = new Set();
    reload();
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [reload, resetFlightFlags]);

  const applySnapshot = useCallback((incoming: ChecklistItem[]) => {
    loadControllerRef.current?.abort();
    if (inFlightCountRef.current > 0) {
      // Kể cả inFlightCount === 1: không ghi đè optimistic đang bay, đánh dấu để hội tụ DB ngay khi mutation xong
      socketEventWhileInFlightRef.current = true;
      return;
    }
    setItems(sortChecklistItems(incoming));
    setLoadedScope(activeScopeRef.current);
    setLoadError(null);
  }, []);

  const finishMutationSuccess = useCallback(
    (requestScope: string, mySeq: number, nextItems: ChecklistItem[]) => {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      if (activeScopeRef.current !== requestScope) return;

      if (inFlightCountRef.current > 0) {
        // Ghi nhớ có mutation đã thành công nhưng chưa áp snapshot (phòng trường hợp mutation song song còn lại lỗi sau)
        skippedSuccessDuringFlightRef.current = true;
        return;
      }

      const needsReload =
        socketEventWhileInFlightRef.current ||
        hadOutOfOrderOrFailureRef.current ||
        skippedSuccessDuringFlightRef.current ||
        mySeq !== mutationSeqRef.current;

      if (needsReload) {
        resetFlightFlags();
        reload({ silent: true });
        return;
      }

      loadControllerRef.current?.abort();
      setItems(sortChecklistItems(nextItems));
      setLoadedScope(requestScope);
      setLoadError(null);
    },
    [reload, resetFlightFlags],
  );

  const finishMutationError = useCallback(
    (requestScope: string) => {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      if (activeScopeRef.current !== requestScope) return;

      if (inFlightCountRef.current > 0) {
        hadOutOfOrderOrFailureRef.current = true;
        return;
      }

      if (
        socketEventWhileInFlightRef.current ||
        hadOutOfOrderOrFailureRef.current ||
        skippedSuccessDuringFlightRef.current
      ) {
        resetFlightFlags();
        reload({ silent: true });
      }
    },
    [reload, resetFlightFlags],
  );

  /**
   * 404 từ PATCH/move/DELETE `:itemId` có thể là mục vừa bị người khác xóa (thẻ vẫn còn) HOẶC chính thẻ đã bị xóa.
   * Phải xác minh bằng `GET /checklist` trước khi gọi `onTaskGone` để không đá nhầm sang màn "mất thẻ".
   */
  const verifyItemNotFound = useCallback(
    async (requestScope: string): Promise<'item-gone' | 'task-gone' | 'error'> => {
      loadControllerRef.current?.abort();
      const controller = new AbortController();
      loadControllerRef.current = controller;
      const seq = ++loadSeqRef.current;

      try {
        const summary = await getChecklist(projectId, taskId, { signal: controller.signal });
        if (controller.signal.aborted || seq !== loadSeqRef.current || activeScopeRef.current !== requestScope) {
          return 'item-gone';
        }
        setNotice('Mục này vừa bị người khác xóa.');
        if (inFlightCountRef.current > 0) {
          socketEventWhileInFlightRef.current = true;
        } else {
          setItems(sortChecklistItems(summary.items));
          setLoadedScope(requestScope);
        }
        return 'item-gone';
      } catch (verifyErr: unknown) {
        if (controller.signal.aborted || seq !== loadSeqRef.current || activeScopeRef.current !== requestScope) {
          return 'error';
        }
        if (verifyErr instanceof ApiError && verifyErr.status === 404) {
          onTaskGoneRef.current?.();
          return 'task-gone';
        }
        setActionError(getErrorMessage(verifyErr));
        return 'error';
      }
    },
    [projectId, taskId],
  );

  const addItem = useCallback(
    async (content: string): Promise<boolean> => {
      const trimmed = content.trim();
      if (!trimmed || addingRef.current) return false;

      const requestScope = `${projectId}/${taskId}`;
      addingRef.current = true;
      setAdding(true);
      setActionError(null);
      setNotice(null);
      loadControllerRef.current?.abort();
      const mySeq = ++mutationSeqRef.current;
      inFlightCountRef.current += 1;

      try {
        const res = await addChecklistItem(projectId, taskId, trimmed);
        finishMutationSuccess(requestScope, mySeq, res.items);
        return activeScopeRef.current === requestScope;
      } catch (err: unknown) {
        finishMutationError(requestScope);
        if (activeScopeRef.current !== requestScope) return false;
        if (err instanceof ApiError && err.status === 404) {
          // POST 404 chắc chắn thẻ/quyền không còn; UI giữ nguyên chữ trong ô nhập để sao chép
          onTaskGoneRef.current?.();
          return false;
        }
        setActionError(getErrorMessage(err));
        if (err instanceof ApiError && err.status === 400 && err.code === 'BAD_REQUEST') {
          // Có thể vừa chạm trần 50 mục do người khác thêm đồng thời → đồng bộ lại danh sách
          reload({ silent: true });
        }
        return false;
      } finally {
        addingRef.current = false;
        setAdding(false);
      }
    },
    [projectId, taskId, finishMutationSuccess, finishMutationError, reload],
  );

  const toggleItem = useCallback(
    async (itemId: string): Promise<void> => {
      if (busyItemIdsRef.current.has(itemId)) return;
      const target = itemsRef.current.find((item) => item.id === itemId);
      if (!target) return;

      const requestScope = `${projectId}/${taskId}`;
      const prevDone = target.isDone;
      const nextDone = !prevDone;

      setItemBusy(itemId, true);
      setActionError(null);
      setNotice(null);
      loadControllerRef.current?.abort();
      setItems((prev) => toggleItemOptimistic(prev, itemId, nextDone));
      const mySeq = ++mutationSeqRef.current;
      inFlightCountRef.current += 1;

      try {
        const res = await updateChecklistItem(projectId, taskId, itemId, { isDone: nextDone });
        finishMutationSuccess(requestScope, mySeq, res.items);
      } catch (err: unknown) {
        if (activeScopeRef.current === requestScope) {
          // Rollback riêng đúng 1 item lỗi để không phá trạng thái tick song song của các mục khác
          setItems((prev) => toggleItemOptimistic(prev, itemId, prevDone));
        }
        finishMutationError(requestScope);
        if (activeScopeRef.current !== requestScope) return;
        if (err instanceof ApiError && err.status === 404) {
          await verifyItemNotFound(requestScope);
          return;
        }
        setActionError(getErrorMessage(err));
      } finally {
        setItemBusy(itemId, false);
      }
    },
    [projectId, taskId, setItemBusy, finishMutationSuccess, finishMutationError, verifyItemNotFound],
  );

  const editItem = useCallback(
    async (itemId: string, content: string): Promise<boolean> => {
      const trimmed = content.trim();
      if (!trimmed || busyItemIdsRef.current.has(itemId)) return false;

      const requestScope = `${projectId}/${taskId}`;
      setItemBusy(itemId, true);
      setActionError(null);
      setNotice(null);
      loadControllerRef.current?.abort();
      const mySeq = ++mutationSeqRef.current;
      inFlightCountRef.current += 1;

      try {
        const res = await updateChecklistItem(projectId, taskId, itemId, { content: trimmed });
        finishMutationSuccess(requestScope, mySeq, res.items);
        return activeScopeRef.current === requestScope;
      } catch (err: unknown) {
        finishMutationError(requestScope);
        if (activeScopeRef.current !== requestScope) return false;
        if (err instanceof ApiError && err.status === 404) {
          const outcome = await verifyItemNotFound(requestScope);
          return outcome === 'item-gone';
        }
        setActionError(getErrorMessage(err));
        return false;
      } finally {
        setItemBusy(itemId, false);
      }
    },
    [projectId, taskId, setItemBusy, finishMutationSuccess, finishMutationError, verifyItemNotFound],
  );

  const moveItem = useCallback(
    async (itemId: string, direction: -1 | 1): Promise<void> => {
      if (reorderingRef.current || busyItemIdsRef.current.has(itemId)) return;
      const current = itemsRef.current;
      const index = current.findIndex((item) => item.id === itemId);
      const toIndex = index + direction;
      if (index === -1 || toIndex < 0 || toIndex >= current.length) return;

      const requestScope = `${projectId}/${taskId}`;
      reorderingRef.current = true;
      setReordering(true);
      setActionError(null);
      setNotice(null);
      loadControllerRef.current?.abort();
      const mySeq = ++mutationSeqRef.current;
      inFlightCountRef.current += 1;

      try {
        const res = await moveChecklistItem(projectId, taskId, itemId, toIndex);
        finishMutationSuccess(requestScope, mySeq, res.items);
      } catch (err: unknown) {
        finishMutationError(requestScope);
        if (activeScopeRef.current !== requestScope) return;
        if (err instanceof ApiError && err.status === 404) {
          await verifyItemNotFound(requestScope);
          return;
        }
        setActionError(getErrorMessage(err));
      } finally {
        reorderingRef.current = false;
        setReordering(false);
      }
    },
    [projectId, taskId, finishMutationSuccess, finishMutationError, verifyItemNotFound],
  );

  const deleteItem = useCallback(
    async (itemId: string): Promise<boolean> => {
      if (busyItemIdsRef.current.has(itemId)) return false;

      const requestScope = `${projectId}/${taskId}`;
      setItemBusy(itemId, true);
      setActionError(null);
      setNotice(null);
      loadControllerRef.current?.abort();
      const mySeq = ++mutationSeqRef.current;
      inFlightCountRef.current += 1;

      try {
        const res = await deleteChecklistItem(projectId, taskId, itemId);
        finishMutationSuccess(requestScope, mySeq, res.items);
        return activeScopeRef.current === requestScope;
      } catch (err: unknown) {
        finishMutationError(requestScope);
        if (activeScopeRef.current !== requestScope) return false;
        if (err instanceof ApiError && err.status === 404) {
          const outcome = await verifyItemNotFound(requestScope);
          return outcome === 'item-gone';
        }
        setActionError(getErrorMessage(err));
        return false;
      } finally {
        setItemBusy(itemId, false);
      }
    },
    [projectId, taskId, setItemBusy, finishMutationSuccess, finishMutationError, verifyItemNotFound],
  );

  const clearActionError = useCallback(() => setActionError(null), []);
  const clearNotice = useCallback(() => setNotice(null), []);
  const progress = useMemo(() => summarizeChecklist(items), [items]);
  const loading = loadedScope !== scope && loadError === null;

  return {
    items,
    progress,
    loading,
    loadError,
    actionError,
    notice,
    clearActionError,
    clearNotice,
    adding,
    reordering,
    busyItemIds,
    reload,
    retryLoad,
    applySnapshot,
    addItem,
    toggleItem,
    editItem,
    moveItem,
    deleteItem,
  };
}
