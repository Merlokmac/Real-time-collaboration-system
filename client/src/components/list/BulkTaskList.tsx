/*
 * View Danh sách có chọn nhiều thẻ + thanh thao tác hàng loạt. Giữ trạng thái chọn và nối ba phần với nhau:
 *   - TaskListView (bảng dòng, có cột ô tích khi được truyền `selection`);
 *   - BulkActionBar (chọn đích, tiến độ, tổng kết);
 *   - useBulkActions (vòng lặp tuần tự gọi API từng thẻ).
 *
 * Khi đang chạy: khóa ô tích và báo lên trang (`onBusyChange`) để khóa bộ chuyển view. Xóa nhiều thẻ có hộp xác nhận
 * nêu số thẻ. Sau khi chạy, bỏ chọn các thẻ đã xong / bỏ qua; thẻ lỗi vẫn được chọn để thử lại.
 */
import { useEffect, useMemo, useState } from 'react';
import { useBulkActions, type BulkAction, type BulkBoardActions } from '../../hooks/useBulkActions';
import type { Board, ProjectMember, Task } from '../../types';
import type { SortState } from '../../utils/taskSort';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { BulkActionBar } from './BulkActionBar';
import { TaskListView, type RowSelection } from './TaskListView';
import styles from './BulkTaskList.module.css';

interface BulkTaskListProps {
  board: Board;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  onOpenTask: (task: Task) => void;
  savingTaskIds: ReadonlySet<string>;
  members: ProjectMember[] | null;
  /** Các hàm của useBoard dùng cho vòng lặp hàng loạt */
  actions: BulkBoardActions;
  /** Báo trang khi vòng lặp bắt đầu / kết thúc (để khóa bộ chuyển chế độ xem) */
  onBusyChange: (busy: boolean) => void;
}

export function BulkTaskList({ board, sort, onSortChange, onOpenTask, savingTaskIds, members, actions, onBusyChange }: BulkTaskListProps) {
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { running, progress, result, run, stop, dismissResult } = useBulkActions(actions);

  useEffect(() => {
    onBusyChange(running);
    // Rời trang khi đang chạy: trả cờ khóa về false
    return () => onBusyChange(false);
  }, [running, onBusyChange]);

  // Chỉ tính thẻ còn trên bảng (người khác xóa / bộ lọc ẩn thì tự rơi khỏi số đã chọn). Giữ thứ tự trên bảng.
  const selectedOnBoard = useMemo(
    () => board.columns.flatMap((c) => c.tasks).filter((t) => selectedIds.has(t.id)).map((t) => t.id),
    [board, selectedIds],
  );
  const selection: RowSelection = useMemo(
    () => ({
      selectedIds: new Set(selectedOnBoard),
      disabled: running,
      onToggle: (taskId) =>
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(taskId)) next.delete(taskId);
          else next.add(taskId);
          return next;
        }),
      // Chỉ tác động lên các dòng ĐANG HIỆN; thẻ đã chọn nhưng đang ẩn không bị đụng tới
      onToggleAll: (visibleIds, select) =>
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const id of visibleIds) {
            if (select) next.add(id);
            else next.delete(id);
          }
          return next;
        }),
    }),
    [selectedOnBoard, running],
  );

  async function runAction(action: BulkAction) {
    const finished = await run(action, selectedOnBoard);
    if (!finished) return;
    // Thẻ xong / bỏ qua thì bỏ chọn; thẻ lỗi và thẻ chưa chạy (bấm Dừng) vẫn được chọn
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of finished.settledIds) next.delete(id);
      return next;
    });
  }

  return (
    <div className={styles.root}>
      <TaskListView
        board={board}
        sort={sort}
        onSortChange={onSortChange}
        onOpenTask={onOpenTask}
        savingTaskIds={savingTaskIds}
        selection={selection}
      />
      <BulkActionBar
        selectedCount={selectedOnBoard.length}
        columns={board.columns}
        labels={board.labels}
        members={members}
        running={running}
        progress={progress}
        result={result}
        onRun={(action) => void runAction(action)}
        onRequestDelete={() => setConfirmingDelete(true)}
        onStop={stop}
        onClearSelection={() => setSelectedIds(new Set())}
        onDismissResult={dismissResult}
      />
      {confirmingDelete && (
        <ConfirmDialog
          title="Xóa các thẻ đã chọn"
          confirmLabel={`Xóa ${selectedOnBoard.length} thẻ`}
          danger
          onConfirm={async () => {
            // Đóng hộp ngay rồi chạy: tiến độ và tổng kết hiện ở thanh phía dưới
            setConfirmingDelete(false);
            void runAction({ kind: 'delete' });
          }}
          onCancel={() => setConfirmingDelete(false)}
        >
          <p>
            Xóa <strong>{selectedOnBoard.length} thẻ</strong>? Việc này không hoàn tác được, kèm bình luận và checklist của các thẻ đó.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
