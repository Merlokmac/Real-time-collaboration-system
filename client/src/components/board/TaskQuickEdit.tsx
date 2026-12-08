/*
 * Phần giao diện sửa nhanh nằm trong TaskCard:
 *   - TaskQuickMenu: nút "⋯" mở menu (Đổi tên, Đặt hạn, Giao cho, Mở chi tiết). Khóa khi thẻ đang chờ server.
 *   - TaskQuickEditor: ô nhập hiện ngay trong thẻ cho mục đang chọn. Không tự lưu khi bấm ra ngoài; chỉ Enter / nút Lưu
 *     mới lưu, Esc / nút Hủy thì bỏ. Như vậy không lưu nhầm khi người dùng chỉ lỡ bấm đi chỗ khác.
 *
 * Không xung đột với kéo thả: TaskCard bỏ qua mọi sự kiện kéo (chuột, chạm, phím Space) bắt nguồn từ vùng có
 * `data-quick-edit` hoặc từ menu (`role="menu"`, render qua portal nhưng React vẫn cho sự kiện nổi bọt lên thẻ).
 * Không dùng stopPropagation vì nó sẽ chặn luôn Esc của DropdownMenu và các phím tắt toàn trang (nghe ở `document`).
 */
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { QuickEdit } from '../../hooks/useQuickEdit';
import type { ProjectMember, Task } from '../../types';
import { dueDateKey } from '../../utils/dates';
import { LIMITS, validateTaskTitle } from '../../utils/validation';
import { DropdownMenu } from '../common/DropdownMenu';
import styles from './TaskQuickEdit.module.css';

export type QuickEditMode = 'title' | 'dueDate' | 'assignee';

interface TaskQuickMenuProps {
  task: Task;
  /** Thẻ đang chờ server: khóa menu */
  disabled: boolean;
  onPick: (mode: QuickEditMode) => void;
  onOpen: (task: Task) => void;
}

export function TaskQuickMenu({ task, disabled, onPick, onOpen }: TaskQuickMenuProps) {
  return (
    <DropdownMenu
      trigger="⋯"
      label={`Sửa nhanh thẻ ${task.title}`}
      className={styles.menuButton}
      disabled={disabled}
      items={[
        { label: 'Đổi tên', onSelect: () => onPick('title') },
        { label: 'Đặt hạn', onSelect: () => onPick('dueDate') },
        { label: 'Giao cho', onSelect: () => onPick('assignee') },
        { label: 'Mở chi tiết', onSelect: () => onOpen(task) },
      ]}
    />
  );
}

interface TaskQuickEditorProps {
  mode: QuickEditMode;
  task: Task;
  /** null = đang tải danh sách thành viên */
  members: ProjectMember[] | null;
  onSubmit: (edit: QuickEdit) => void;
  onCancel: () => void;
}

export function TaskQuickEditor({ mode, task, members, onSubmit, onCancel }: TaskQuickEditorProps) {
  const id = useId();
  const [title, setTitle] = useState(task.title);
  const [dueDate, setDueDate] = useState(dueDateKey(task) ?? '');
  const [assigneeId, setAssigneeId] = useState(task.assigneeId ?? '');
  const [error, setError] = useState<string | undefined>();

  function submit() {
    if (mode === 'title') {
      const message = validateTaskTitle(title);
      if (message) return setError(message);
      // Không đổi gì thì không gọi API
      if (title.trim() === task.title) return onCancel();
      onSubmit({ kind: 'title', title: title.trim() });
    } else if (mode === 'dueDate') {
      if (!dueDate) return setError('Chọn một ngày, hoặc bấm "Bỏ hạn".');
      if (dueDate === dueDateKey(task)) return onCancel();
      onSubmit({ kind: 'dueDate', dueDate });
    } else {
      if (assigneeId === (task.assigneeId ?? '')) return onCancel();
      const person = members?.find((m) => m.userId === assigneeId)?.user ?? null;
      onSubmit({ kind: 'assignee', assignee: person });
    }
  }

  function handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onCancel();
    } else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
      // Enter khi bộ gõ tiếng Việt đang ghép chữ chỉ là chốt chữ, chưa phải lưu
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      submit();
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    submit();
  }

  return (
    <form className={styles.editor} data-quick-edit onSubmit={handleSubmit} onKeyDown={handleKeyDown}>
      {mode === 'title' && (
        <>
          <label htmlFor={`${id}-title`} className={styles.srOnly}>
            Tên thẻ
          </label>
          <input
            id={`${id}-title`}
            className={styles.input}
            value={title}
            maxLength={LIMITS.taskTitleMax + 50}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(undefined);
            }}
          />
        </>
      )}
      {mode === 'dueDate' && (
        <>
          <label htmlFor={`${id}-due`} className={styles.label}>
            Hạn
          </label>
          <input
            id={`${id}-due`}
            type="date"
            className={styles.input}
            value={dueDate}
            autoFocus
            aria-invalid={error ? true : undefined}
            onChange={(e) => {
              setDueDate(e.target.value);
              setError(undefined);
            }}
          />
        </>
      )}
      {mode === 'assignee' && (
        <>
          <label htmlFor={`${id}-assignee`} className={styles.label}>
            Giao cho
          </label>
          <select id={`${id}-assignee`} className={styles.input} value={assigneeId} autoFocus onChange={(e) => setAssigneeId(e.target.value)}>
            <option value="">Chưa giao</option>
            {(members ?? []).map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.user.name}
              </option>
            ))}
          </select>
          {members === null && <span className={styles.hint}>Đang tải danh sách thành viên…</span>}
        </>
      )}

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div className={styles.buttons}>
        <button type="submit" className={styles.primary}>
          Lưu
        </button>
        {mode === 'dueDate' && task.dueDate && (
          <button type="button" className={styles.secondary} onClick={() => onSubmit({ kind: 'dueDate', dueDate: null })}>
            Bỏ hạn
          </button>
        )}
        <button type="button" className={styles.secondary} onClick={onCancel}>
          Hủy
        </button>
      </div>
    </form>
  );
}
