/*
 * Thao tác hàng loạt trên nhiều thẻ (view Danh sách): Chuyển cột / Giao cho / Thêm nhãn / Xóa.
 *
 * Server KHÔNG có API hàng loạt (xem docs/backend-issues.md mục 18), nên gọi LẦN LƯỢT từng thẻ, tuần tự chứ không song song:
 *   - chuyển cột: thẻ nào xuống cuối cột trước thì xếp trước, thứ tự cuối cột ổn định (song song thì thứ tự tùy mạng);
 *   - không dồn N request cùng lúc lên server;
 *   - mỗi thẻ đi qua `patchTaskOptimistic` / `moveTaskToEnd` của useBoard nên giữ đúng quy tắc version, khóa, hoàn tác.
 *
 * Mỗi vòng lặp đọc thẻ MỚI NHẤT từ bảng (`getLatestTask`), không dùng bản chụp lúc người dùng chọn:
 *   - thẻ đã bị xóa / bị bộ lọc ẩn trong lúc chạy → bỏ qua và ghi "đã bị xóa hoặc ẩn bởi bộ lọc" (KHÔNG tính là lỗi API);
 *   - `version` do patchTaskOptimistic tự đọc; "thêm nhãn" lấy `labelIds` hiện tại của đúng thẻ đó rồi gộp thêm nhãn mới,
 *     nên không làm mất nhãn khác của từng thẻ.
 * Có tiến độ "Đang xử lý 3/10" và nút Dừng (dừng ngay sau thẻ đang chạy). Xong thì có tổng kết: số thành công, thẻ lỗi
 * kèm lý do (409, 404, mạng...). Không tự hoàn tác các thẻ đã xong. Rời trang thì dừng vòng lặp.
 * Bảng đang lọc thì tải lại MỘT lần ở cuối (thẻ có thể không còn khớp bộ lọc).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, getErrorMessage } from '../api/client';
import type { Task, User } from '../types';
import type { TaskPatch, TaskPreview } from './useBoard';

export type BulkAction =
  | { kind: 'move'; columnId: string; columnName: string }
  | { kind: 'assign'; assignee: User | null }
  | { kind: 'addLabel'; labelId: string }
  | { kind: 'delete' };

/** Một dòng trong tổng kết: thẻ nào, vì sao. */
export interface BulkNote {
  taskId: string;
  title: string;
  reason: string;
}

export interface BulkResult {
  kind: BulkAction['kind'];
  total: number;
  succeeded: number;
  /** Lỗi khi gọi API: các thẻ này vẫn được chọn để thử lại */
  failed: BulkNote[];
  /** Không cần làm (đã đúng sẵn) hoặc thẻ không còn trên bảng: KHÔNG phải lỗi */
  skipped: BulkNote[];
  /** Số thẻ chưa chạy do bấm Dừng */
  notRun: number;
  stopped: boolean;
  /** Thẻ không cần chọn nữa (thành công + bỏ qua) */
  settledIds: string[];
}

export interface BulkProgress {
  done: number;
  total: number;
}

/** Các hàm của useBoard mà vòng lặp cần */
export interface BulkBoardActions {
  getLatestTask: (taskId: string) => Task | undefined;
  moveTaskToEnd: (taskId: string, toColumnId: string, options?: { skipReload?: boolean }) => Promise<Task | undefined>;
  patchTaskOptimistic: (taskId: string, changes: TaskPatch, preview?: TaskPreview, options?: { skipReload?: boolean }) => Promise<Task>;
  deleteTask: (taskId: string) => Promise<void>;
  reload: () => void;
  /** Bảng đang lọc → tải lại một lần ở cuối */
  boardPartial: boolean;
}

/** Lý do lỗi bằng tiếng Việt ngắn gọn cho tổng kết. */
export function describeBulkError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'VERSION_CONFLICT') return 'người khác vừa sửa thẻ (409)';
    if (err.code === 'NOT_FOUND') return 'thẻ hoặc đích không còn tồn tại (404)';
    if (err.status === 0) return 'lỗi mạng';
    return err.message;
  }
  return err instanceof Error ? err.message : getErrorMessage(err);
}

/** Làm một thẻ; trả về lý do "bỏ qua" nếu không cần làm, null nếu đã gọi API xong, ném lỗi nếu API lỗi. */
async function processOne(a: BulkBoardActions, action: BulkAction, task: Task): Promise<string | null> {
  switch (action.kind) {
    case 'move':
      if (task.columnId === action.columnId) return 'đã ở cột này';
      await a.moveTaskToEnd(task.id, action.columnId, { skipReload: true });
      return null;
    case 'assign': {
      const to = action.assignee?.id ?? null;
      if (task.assigneeId === to) return action.assignee ? 'đã giao cho người này' : 'đã chưa giao';
      await a.patchTaskOptimistic(task.id, { assigneeId: to }, { assigneeId: to, assignee: action.assignee }, { skipReload: true });
      return null;
    }
    case 'addLabel': {
      if (task.labels.some((l) => l.id === action.labelId)) return 'đã có nhãn này';
      // Gộp với nhãn HIỆN CÓ của thẻ (đọc ở vòng này), không ghi đè
      const labelIds = [...task.labels.map((l) => l.id), action.labelId];
      await a.patchTaskOptimistic(task.id, { labelIds }, {}, { skipReload: true });
      return null;
    }
    case 'delete':
      await a.deleteTask(task.id);
      return null;
  }
}

export function useBulkActions(actions: BulkBoardActions) {
  // Luôn dùng bản mới nhất của các hàm mà không bắt vòng lặp đang chạy phải đổi hàm giữa chừng
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<BulkProgress | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  // Cờ hủy trong ref (không phải state): vòng lặp async cần đọc giá trị MỚI NHẤT ở mỗi vòng
  const cancelRef = useRef(false);
  const runningRef = useRef(false);

  // Rời trang (unmount) thì dừng vòng lặp
  useEffect(() => {
    return () => {
      cancelRef.current = true;
    };
  }, []);

  const stop = useCallback(() => {
    cancelRef.current = true;
  }, []);

  const dismissResult = useCallback(() => setResult(null), []);

  const run = useCallback(async (action: BulkAction, taskIds: string[]): Promise<BulkResult | null> => {
    if (runningRef.current || taskIds.length === 0) return null;
    runningRef.current = true;
    cancelRef.current = false;
    setRunning(true);
    setResult(null);
    setProgress({ done: 0, total: taskIds.length });

    // Nhớ tên thẻ lúc bắt đầu để tổng kết vẫn nêu được tên thẻ đã bị xóa giữa chừng
    const titles = new Map(taskIds.map((id) => [id, actionsRef.current.getLatestTask(id)?.title ?? '(không rõ tên)']));
    const failed: BulkNote[] = [];
    const skipped: BulkNote[] = [];
    const settledIds: string[] = [];
    let succeeded = 0;
    let processed = 0;

    for (const taskId of taskIds) {
      if (cancelRef.current) break;
      const task = actionsRef.current.getLatestTask(taskId);
      if (!task) {
        // Bị người khác xóa hoặc bị bộ lọc ẩn trong lúc chạy: không phải lỗi gọi API
        skipped.push({ taskId, title: titles.get(taskId) ?? '', reason: 'đã bị xóa hoặc ẩn bởi bộ lọc' });
        settledIds.push(taskId);
      } else {
        try {
          const skipReason = await processOne(actionsRef.current, action, task);
          settledIds.push(taskId);
          if (skipReason) skipped.push({ taskId, title: task.title, reason: skipReason });
          else succeeded += 1;
        } catch (err) {
          failed.push({ taskId, title: task.title, reason: describeBulkError(err) });
        }
      }
      processed += 1;
      setProgress({ done: processed, total: taskIds.length });
    }

    // Bảng đang lọc: thẻ vừa đổi có thể không còn khớp bộ lọc → tải lại MỘT lần, không phải mỗi thẻ một lần
    if (actionsRef.current.boardPartial && action.kind !== 'delete') actionsRef.current.reload();

    const finished: BulkResult = {
      kind: action.kind,
      total: taskIds.length,
      succeeded,
      failed,
      skipped,
      notRun: taskIds.length - processed,
      stopped: cancelRef.current && processed < taskIds.length,
      settledIds,
    };
    runningRef.current = false;
    setRunning(false);
    setProgress(null);
    setResult(finished);
    return finished;
  }, []);

  return { running, progress, result, run, stop, dismissResult };
}
