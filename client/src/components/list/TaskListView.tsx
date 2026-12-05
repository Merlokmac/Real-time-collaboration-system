/*
 * Chế độ xem Danh sách: mọi thẻ của bảng dạng bảng dòng (Tiêu đề | Cột | Người phụ trách | Hạn | Nhãn).
 *
 * Dùng CHÍNH `board` của useBoard (qua props), nên realtime, bộ lọc ở server, nhãn đổi tên... tự đồng bộ như view Bảng
 * và view này không gọi API riêng. Bảng đang lọc thì danh sách cũng chỉ có thẻ khớp (số dòng = số thẻ của bảng).
 *
 * Sắp xếp: trạng thái nằm trên URL (?sort=&dir=, xem utils/boardView.ts), hàm sắp xếp thuần ở utils/taskSort.ts.
 * Bấm tiêu đề cột: chưa sắp theo cột đó → tăng dần; đang tăng → giảm dần; đang giảm → bỏ sắp xếp (về thứ tự trên bảng).
 *
 * Trợ năng: <table> thật, <th scope="col"> với aria-sort. Mỗi dòng focus được (Tab), Enter hoặc bấm là mở thẻ.
 * Điện thoại (<= 640px): CSS biến mỗi dòng thành một thẻ dọc; hàng tiêu đề ẩn đi nên có ô chọn "Sắp xếp theo" riêng.
 *
 * `selection` (tùy chọn) bật cột ô tích để chọn nhiều dòng: dùng cho thao tác hàng loạt (xem components/list/BulkTaskList).
 */
import { useMemo, type KeyboardEvent } from 'react';
import type { Board, Task } from '../../types';
import { textColorOn } from '../../utils/color';
import { dueDateKey, formatDueDay } from '../../utils/dates';
import { SORT_KEYS, sortRows, type ListRow, type SortKey, type SortState } from '../../utils/taskSort';
import { Avatar } from '../common/Avatar';
import styles from './TaskListView.module.css';

const COLUMN_TITLE: Record<SortKey, string> = {
  title: 'Tiêu đề',
  column: 'Cột',
  assignee: 'Người phụ trách',
  due: 'Hạn',
  labels: 'Nhãn',
};

/** Chọn nhiều dòng (do BulkTaskList quản lý) */
export interface RowSelection {
  selectedIds: ReadonlySet<string>;
  onToggle: (taskId: string) => void;
  /** Chọn / bỏ chọn tất cả các dòng ĐANG HIỆN (đã lọc), truyền id của chúng */
  onToggleAll: (visibleIds: string[], select: boolean) => void;
  /** Khóa ô tích (đang chạy thao tác hàng loạt) */
  disabled: boolean;
}

interface TaskListViewProps {
  board: Board;
  sort: SortState | null;
  onSortChange: (sort: SortState | null) => void;
  onOpenTask: (task: Task) => void;
  /** Thẻ đang chờ server: hiện "Đang lưu…" */
  savingTaskIds: ReadonlySet<string>;
  selection?: RowSelection;
}

/** Bấm một tiêu đề cột: tăng dần → giảm dần → bỏ sắp xếp. */
function nextSort(current: SortState | null, key: SortKey): SortState | null {
  if (current?.key !== key) return { key, dir: 'asc' };
  return current.dir === 'asc' ? { key, dir: 'desc' } : null;
}

export function TaskListView({ board, sort, onSortChange, onOpenTask, savingTaskIds, selection }: TaskListViewProps) {
  // Dựng danh sách dòng theo thứ tự trên bảng (cột rồi vị trí), sau đó mới sắp xếp
  const rows = useMemo(() => {
    const all: ListRow[] = board.columns.flatMap((column, columnIndex) =>
      column.tasks.map((task) => ({ task, columnIndex, columnName: column.name, columnIsDone: column.isDone })),
    );
    return sortRows(all, sort);
  }, [board, sort]);

  const visibleIds = rows.map((r) => r.task.id);
  const selectedCount = selection ? visibleIds.filter((id) => selection.selectedIds.has(id)).length : 0;
  const allSelected = rows.length > 0 && selectedCount === rows.length;

  function handleRowKeyDown(e: KeyboardEvent<HTMLTableRowElement>, task: Task) {
    // Chỉ khi chính dòng đang focus: Enter trong ô tích hay nút bên trong không được mở thẻ
    if (e.key === 'Enter' && e.target === e.currentTarget) {
      e.preventDefault();
      onOpenTask(task);
    }
  }

  return (
    <div className={styles.wrap}>
      {/* Điện thoại: tiêu đề cột bị ẩn nên cần cách khác để sắp xếp */}
      <div className={styles.mobileSort}>
        <label htmlFor="list-sort-key">Sắp xếp theo</label>
        <select
          id="list-sort-key"
          value={sort?.key ?? ''}
          onChange={(e) => onSortChange(e.target.value ? { key: e.target.value as SortKey, dir: sort?.dir ?? 'asc' } : null)}
        >
          <option value="">Thứ tự trên bảng</option>
          {SORT_KEYS.map((key) => (
            <option key={key} value={key}>
              {COLUMN_TITLE[key]}
            </option>
          ))}
        </select>
        {sort && (
          <button type="button" onClick={() => onSortChange({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })}>
            {sort.dir === 'asc' ? 'Tăng dần ▲' : 'Giảm dần ▼'}
          </button>
        )}
      </div>

      <p className={styles.count} role="status" aria-live="polite">
        {rows.length} thẻ
      </p>

      {rows.length === 0 ? (
        <p className={styles.empty}>Chưa có thẻ nào để hiện.</p>
      ) : (
        <table className={styles.table}>
          <caption className={styles.srOnly}>Danh sách thẻ của dự án</caption>
          <thead>
            <tr>
              {selection && (
                <th scope="col" className={styles.checkCell}>
                  <input
                    type="checkbox"
                    aria-label="Chọn tất cả các thẻ đang hiện"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = selectedCount > 0 && !allSelected;
                    }}
                    disabled={selection.disabled}
                    onChange={(e) => selection.onToggleAll(visibleIds, e.target.checked)}
                  />
                </th>
              )}
              {SORT_KEYS.map((key) => {
                const active = sort?.key === key;
                return (
                  <th
                    key={key}
                    scope="col"
                    className={styles[`col_${key}`]}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    <button type="button" className={styles.sortButton} onClick={() => onSortChange(nextSort(sort, key))}>
                      {COLUMN_TITLE[key]}
                      <span aria-hidden="true" className={styles.arrow}>
                        {active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}
                      </span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <TaskRow
                key={row.task.id}
                row={row}
                saving={savingTaskIds.has(row.task.id)}
                selection={selection}
                onOpen={onOpenTask}
                onKeyDown={handleRowKeyDown}
              />
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

interface TaskRowProps {
  row: ListRow;
  saving: boolean;
  selection?: RowSelection;
  onOpen: (task: Task) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>, task: Task) => void;
}

function TaskRow({ row, saving, selection, onOpen, onKeyDown }: TaskRowProps) {
  const { task } = row;
  const dueKey = dueDateKey(task);
  const selected = selection?.selectedIds.has(task.id) ?? false;
  return (
    <tr
      className={`${styles.row} ${selected ? styles.selectedRow : ''}`}
      tabIndex={0}
      aria-busy={saving || undefined}
      onClick={() => onOpen(task)}
      onKeyDown={(e) => onKeyDown(e, task)}
    >
      {selection && (
        <td className={styles.checkCell} onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            aria-label={`Chọn thẻ ${task.title}`}
            checked={selected}
            disabled={selection.disabled}
            onChange={() => selection.onToggle(task.id)}
          />
        </td>
      )}
      <td className={styles.titleCell} data-label="Tiêu đề">
        <span className={styles.title}>{task.title}</span>
        {saving && <span className={styles.saving}> Đang lưu…</span>}
      </td>
      <td data-label="Cột">
        {row.columnName}
        {row.columnIsDone && <span className={styles.done} title="Cột hoàn thành"> ✓</span>}
      </td>
      <td data-label="Người phụ trách">
        {task.assignee ? (
          <span className={styles.person}>
            <Avatar name={task.assignee.name} id={task.assignee.id} src={task.assignee.avatarUrl} size="sm" />
            {task.assignee.name}
          </span>
        ) : (
          <span className={styles.muted}>Chưa giao</span>
        )}
      </td>
      <td data-label="Hạn">
        {task.dueDate && dueKey ? (
          <span className={task.isOverdue ? styles.overdue : undefined}>
            <time dateTime={task.dueDate}>{formatDueDay(task.dueDate)}</time>
            {task.isOverdue && ' · Quá hạn'}
          </span>
        ) : (
          <span className={styles.muted}>Không có</span>
        )}
      </td>
      <td data-label="Nhãn">
        {task.labels.length > 0 ? (
          <ul className={styles.labels}>
            {task.labels.map((label) => (
              <li key={label.id} className={styles.label} style={{ background: label.color, color: textColorOn(label.color) }}>
                {label.name}
              </li>
            ))}
          </ul>
        ) : (
          <span className={styles.muted}>Không có</span>
        )}
      </td>
    </tr>
  );
}
