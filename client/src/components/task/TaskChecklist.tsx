/*
 * Danh sách việc cần làm (checklist) trong hộp thoại chi tiết thẻ (nằm NGOÀI <form> bản nháp của thẻ).
 *
 * Lưu ý bất biến:
 *   - Ô nhập văn bản (thêm mới & sửa inline) dùng `readOnly` (KHÔNG `disabled`) khi thẻ bị xóa để người dùng vẫn
 *     bôi đen / Ctrl+C được chữ đang gõ; chỉ khóa `disabled` cho checkbox và các nút thao tác.
 *   - Phím Esc: trên ô thêm mục chỉ `stopPropagation` khi ô đang có chữ hoặc lỗi (ô rỗng sạch để Esc đóng Modal);
 *     trên ô sửa inline khi `!readOnly` thì `stopPropagation` và thoát sửa, khi `readOnly` để Esc nổi bọt đóng Modal.
 *   - Khi `POST /checklist` thất bại (kể cả 404), KHÔNG xóa `newContent` trước khi server trả 201 để `checklistUnsaved`
 *     luôn `true` và giữ nguyên chữ cho người dùng sao chép.
 */
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { getErrorMessage } from '../../api/client';
import { useTaskChecklist } from '../../hooks/useTaskChecklist';
import { useTaskChecklistRealtime } from '../../hooks/useTaskChecklistRealtime';
import type { ChecklistItem } from '../../types';
import { LIMITS, validateChecklistContent } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import { Spinner } from '../common/Spinner';
import styles from './TaskChecklist.module.css';

interface TaskChecklistProps {
  projectId: string;
  taskId: string;
  roomJoinSeq: number;
  /** Thẻ đã bị xóa / mất quyền: khóa thao tác ghi nhưng giữ chữ `readOnly` để sao chép */
  readOnly: boolean;
  /** Báo cho TaskDetail biết đang có chữ ở ô thêm hoặc đang sửa inline (tách khỏi draft.dirty) */
  onUnsavedChange: (dirty: boolean) => void;
  /** Gọi khi chắc chắn THẺ đã bị xóa hoặc mất quyền */
  onTaskGone: () => void;
}

interface ChecklistRowProps {
  item: ChecklistItem;
  index: number;
  total: number;
  readOnly: boolean;
  busy: boolean;
  reordering: boolean;
  checkboxRef: (el: HTMLInputElement | null) => void;
  onToggle: (itemId: string) => void;
  onEdit: (itemId: string, content: string) => Promise<boolean>;
  onMove: (itemId: string, direction: -1 | 1) => void;
  onDelete: (itemId: string, index: number) => void;
  onEditingChange: (itemId: string, editing: boolean) => void;
}

function ChecklistRow({
  item,
  index,
  total,
  readOnly,
  busy,
  reordering,
  checkboxRef,
  onToggle,
  onEdit,
  onMove,
  onDelete,
  onEditingChange,
}: ChecklistRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(item.content);
  const [editError, setEditError] = useState<string | null>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    onEditingChange(item.id, editing);
    return () => onEditingChange(item.id, false);
  }, [item.id, editing, onEditingChange]);

  useEffect(() => {
    if (editing) {
      editInputRef.current?.focus();
    }
  }, [editing]);

  function startEdit() {
    if (readOnly || busy) return;
    setDraft(item.content);
    setEditError(null);
    setEditing(true);
  }

  function cancelEdit() {
    setEditing(false);
    setEditError(null);
    requestAnimationFrame(() => editButtonRef.current?.focus());
  }

  async function saveEdit() {
    if (readOnly || busy) return;
    const validationError = validateChecklistContent(draft);
    if (validationError) {
      setEditError(validationError);
      return;
    }
    const trimmed = draft.trim();
    if (trimmed === item.content) {
      cancelEdit();
      return;
    }
    setEditError(null);
    const ok = await onEdit(item.id, trimmed);
    if (ok) {
      setEditing(false);
      requestAnimationFrame(() => editButtonRef.current?.focus());
    }
  }

  function handleEditKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      if (readOnly) return;
      e.stopPropagation();
      cancelEdit();
      return;
    }
    if (e.key === 'Enter') {
      if (readOnly || e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void saveEdit();
    }
  }

  if (editing) {
    return (
      <li className={styles.rowEditing}>
        <div className={styles.editBox}>
          <input
            ref={editInputRef}
            type="text"
            className={styles.textInput}
            value={draft}
            readOnly={readOnly}
            maxLength={LIMITS.checklistItemMax}
            aria-label="Sửa nội dung mục việc cần làm"
            onChange={(e) => {
              setDraft(e.target.value);
              if (editError) setEditError(null);
            }}
            onKeyDown={handleEditKeyDown}
          />
          {editError && (
            <p className={styles.fieldError} role="alert">
              {editError}
            </p>
          )}
          <div className={styles.editActions}>
            <Button variant="primary" disabled={readOnly || busy} loading={busy} onClick={() => void saveEdit()}>
              Lưu
            </Button>
            <Button variant="secondary" disabled={readOnly || busy} onClick={cancelEdit}>
              Hủy
            </Button>
          </div>
        </div>
      </li>
    );
  }

  return (
    <li className={`${styles.row} ${item.isDone ? styles.rowDone : ''}`}>
      <label className={styles.checkLabel}>
        <input
          ref={checkboxRef}
          type="checkbox"
          className={styles.checkbox}
          checked={item.isDone}
          disabled={readOnly || busy}
          onChange={() => onToggle(item.id)}
        />
        <span className={styles.itemText}>{item.content}</span>
      </label>

      <div className={styles.rowActions}>
        <button
          ref={editButtonRef}
          type="button"
          className={styles.iconBtn}
          disabled={readOnly || busy}
          onClick={startEdit}
          aria-label={`Sửa mục "${item.content}"`}
          title="Sửa"
        >
          Sửa
        </button>
        <button
          type="button"
          className={styles.iconBtn}
          disabled={readOnly || busy || reordering || index === 0}
          onClick={() => onMove(item.id, -1)}
          aria-label={`Đưa mục "${item.content}" lên trên`}
          title="Lên trên"
        >
          ↑
        </button>
        <button
          type="button"
          className={styles.iconBtn}
          disabled={readOnly || busy || reordering || index === total - 1}
          onClick={() => onMove(item.id, 1)}
          aria-label={`Đưa mục "${item.content}" xuống dưới`}
          title="Xuống dưới"
        >
          ↓
        </button>
        <button
          type="button"
          className={`${styles.iconBtn} ${styles.deleteBtn}`}
          disabled={readOnly || busy}
          onClick={() => onDelete(item.id, index)}
          aria-label={`Xóa mục "${item.content}"`}
          title="Xóa"
        >
          ×
        </button>
      </div>
    </li>
  );
}

export function TaskChecklist({
  projectId,
  taskId,
  roomJoinSeq,
  readOnly,
  onUnsavedChange,
  onTaskGone,
}: TaskChecklistProps) {
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addInputRef = useRef<HTMLInputElement>(null);
  const checkboxRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [newContent, setNewContent] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [editingIds, setEditingIds] = useState<ReadonlySet<string>>(() => new Set());

  const {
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
  } = useTaskChecklist({ projectId, taskId, onTaskGone });

  const handleSilentReload = useCallback(() => reload({ silent: true }), [reload]);
  useTaskChecklistRealtime(taskId, { applySnapshot, reload: handleSilentReload }, roomJoinSeq);

  const handleEditingChange = useCallback((itemId: string, isEditing: boolean) => {
    setEditingIds((prev) => {
      const has = prev.has(itemId);
      if (has === isEditing) return prev;
      const next = new Set(prev);
      if (isEditing) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
  }, []);

  const reachedLimit = progress.total >= LIMITS.checklistMaxItems;
  // Khi chạm trần 50 mục qua realtime, ô thêm mục bị ẩn → không để checklistUnsaved bị kẹt true do newContent cũ
  const hasUnsaved = (!reachedLimit && newContent.trim() !== '') || editingIds.size > 0;
  useEffect(() => {
    onUnsavedChange(hasUnsaved);
  }, [hasUnsaved, onUnsavedChange]);

  useEffect(() => {
    return () => onUnsavedChange(false);
  }, [onUnsavedChange]);

  async function handleAdd() {
    if (readOnly || adding) return;
    const validationError = validateChecklistContent(newContent);
    if (validationError) {
      setAddError(validationError);
      return;
    }
    setAddError(null);
    const created = await addItem(newContent);
    if (created) {
      setNewContent('');
      requestAnimationFrame(() => addInputRef.current?.focus());
    }
  }

  function handleAddKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      // Ô rỗng sạch hoặc readOnly: để Esc nổi bọt đóng Modal của TaskDetail
      if (readOnly || (newContent === '' && addError === null)) return;
      e.stopPropagation();
      setNewContent('');
      setAddError(null);
      return;
    }
    if (e.key === 'Enter') {
      if (readOnly || e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void handleAdd();
    }
  }

  async function handleDelete(itemId: string, deletedIndex: number) {
    if (readOnly) return;
    const nextFocusCandidate = items[deletedIndex + 1]?.id ?? items[deletedIndex - 1]?.id ?? null;
    const ok = await deleteItem(itemId);
    if (!ok) return;
    requestAnimationFrame(() => {
      if (nextFocusCandidate && checkboxRefs.current[nextFocusCandidate]) {
        checkboxRefs.current[nextFocusCandidate]?.focus();
      } else if (addInputRef.current) {
        addInputRef.current.focus();
      } else {
        headingRef.current?.focus();
      }
    });
  }

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <div className={styles.header}>
        <h3 ref={headingRef} id={headingId} className={styles.title} tabIndex={-1}>
          Việc cần làm
        </h3>
        {progress.total > 0 && (
          <span className={styles.counter}>
            {progress.done}/{progress.total} ({progress.percent}%)
          </span>
        )}
      </div>

      {progress.total > 0 && (
        <div
          className={styles.progressTrack}
          role="progressbar"
          aria-label="Tiến độ danh sách việc cần làm"
          aria-valuenow={progress.percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className={styles.progressFill} style={{ width: `${progress.percent}%` }} />
        </div>
      )}

      {notice && (
        <div className={styles.notice} role="status">
          <span>{notice}</span>
          <button type="button" className={styles.dismissBtn} onClick={clearNotice} aria-label="Đóng thông báo">
            ×
          </button>
        </div>
      )}

      {actionError && (
        <div className={styles.actionErrorWrap}>
          <ErrorMessage>{actionError}</ErrorMessage>
          <button type="button" className={styles.dismissError} onClick={clearActionError} aria-label="Đóng lỗi">
            ×
          </button>
        </div>
      )}

      {loading ? (
        <div className={styles.center}>
          <Spinner label="Đang tải danh sách việc cần làm…" />
        </div>
      ) : loadError ? (
        <div className={styles.loadError}>
          <ErrorMessage>Không tải được danh sách việc cần làm. {getErrorMessage(loadError)}</ErrorMessage>
          <Button variant="secondary" onClick={retryLoad}>
            Thử lại
          </Button>
        </div>
      ) : (
        <>
          {items.length > 0 && (
            <ul className={styles.list}>
              {items.map((item, index) => (
                <ChecklistRow
                  key={item.id}
                  item={item}
                  index={index}
                  total={items.length}
                  readOnly={readOnly}
                  busy={busyItemIds.has(item.id)}
                  reordering={reordering}
                  checkboxRef={(el) => {
                    checkboxRefs.current[item.id] = el;
                  }}
                  onToggle={(id) => void toggleItem(id)}
                  onEdit={editItem}
                  onMove={(id, dir) => void moveItem(id, dir)}
                  onDelete={(id, idx) => void handleDelete(id, idx)}
                  onEditingChange={handleEditingChange}
                />
              ))}
            </ul>
          )}

          {reachedLimit ? (
            <p className={styles.limitNote}>
              Đã đạt tối đa {LIMITS.checklistMaxItems} mục cho công việc này.
            </p>
          ) : (
            <div className={styles.addWrap}>
              <div className={styles.addRow}>
                <input
                  ref={addInputRef}
                  type="text"
                  className={styles.textInput}
                  placeholder="Thêm việc cần làm…"
                  value={newContent}
                  readOnly={readOnly}
                  maxLength={LIMITS.checklistItemMax}
                  aria-label="Thêm mục việc cần làm mới"
                  onChange={(e) => {
                    setNewContent(e.target.value);
                    if (addError) setAddError(null);
                  }}
                  onKeyDown={handleAddKeyDown}
                />
                <Button
                  variant="secondary"
                  disabled={readOnly || adding || newContent.trim() === ''}
                  loading={adding}
                  onClick={() => void handleAdd()}
                >
                  Thêm
                </Button>
              </div>
              {addError && (
                <p className={styles.fieldError} role="alert">
                  {addError}
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
