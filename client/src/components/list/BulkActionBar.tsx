/*
 * Thanh hành động hàng loạt ở đáy view Danh sách. Ba trạng thái:
 *   - có thẻ được chọn: chọn đích (cột / người / nhãn) rồi bấm nút tương ứng, hoặc Xóa;
 *   - đang chạy: "Đang xử lý 3/10" + nút Dừng, mọi ô chọn bị khóa;
 *   - vừa chạy xong: tổng kết "8 thành công, 2 lỗi" kèm tên thẻ lỗi và lý do. Thẻ lỗi vẫn được chọn để thử lại.
 * Component chỉ vẽ; vòng lặp xử lý ở hooks/useBulkActions.ts.
 */
import { useState } from 'react';
import type { BoardColumn, Label, ProjectMember } from '../../types';
import type { BulkAction, BulkProgress, BulkResult } from '../../hooks/useBulkActions';
import { Button } from '../common/Button';
import styles from './BulkActionBar.module.css';

interface BulkActionBarProps {
  selectedCount: number;
  columns: BoardColumn[];
  labels: Label[];
  /** null = đang tải */
  members: ProjectMember[] | null;
  running: boolean;
  progress: BulkProgress | null;
  result: BulkResult | null;
  onRun: (action: BulkAction) => void;
  onRequestDelete: () => void;
  onStop: () => void;
  onClearSelection: () => void;
  onDismissResult: () => void;
}

const KIND_LABEL: Record<BulkAction['kind'], string> = {
  move: 'Chuyển cột',
  assign: 'Giao cho',
  addLabel: 'Thêm nhãn',
  delete: 'Xóa',
};

export function BulkActionBar({
  selectedCount,
  columns,
  labels,
  members,
  running,
  progress,
  result,
  onRun,
  onRequestDelete,
  onStop,
  onClearSelection,
  onDismissResult,
}: BulkActionBarProps) {
  const [columnId, setColumnId] = useState('');
  // '' = chưa chọn; 'none' = "Chưa giao"
  const [assigneeId, setAssigneeId] = useState('');
  const [labelId, setLabelId] = useState('');

  if (selectedCount === 0 && !running && !result) return null;

  return (
    <div className={styles.bar} role="region" aria-label="Thao tác hàng loạt">
      {running && progress && (
        <div className={styles.running}>
          <span role="status" aria-live="polite">
            Đang xử lý {progress.done}/{progress.total}…
          </span>
          <Button variant="secondary" onClick={onStop}>
            Dừng
          </Button>
        </div>
      )}

      {!running && result && (
        <div className={styles.summary} role="status">
          <p className={styles.summaryText}>
            <strong>
              {KIND_LABEL[result.kind]}: {result.succeeded} thành công, {result.failed.length} lỗi
            </strong>
            {result.skipped.length > 0 && `, ${result.skipped.length} bỏ qua`}
            {result.stopped && `, ${result.notRun} thẻ chưa chạy (đã dừng)`}
            .
          </p>
          {result.failed.length > 0 && (
            <ul className={styles.notes}>
              {result.failed.map((f) => (
                <li key={f.taskId}>
                  <strong>{f.title}</strong>: {f.reason}
                </li>
              ))}
              <li className={styles.retryHint}>Các thẻ lỗi vẫn đang được chọn, bấm lại thao tác để thử lại.</li>
            </ul>
          )}
          {result.skipped.length > 0 && (
            <details className={styles.skipped}>
              <summary>{result.skipped.length} thẻ bỏ qua (không phải lỗi)</summary>
              <ul className={styles.notes}>
                {result.skipped.map((s) => (
                  <li key={s.taskId}>
                    {s.title}: {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <Button variant="ghost" onClick={onDismissResult}>
            Đóng tổng kết
          </Button>
        </div>
      )}

      {!running && selectedCount > 0 && (
        <div className={styles.controls}>
          <span className={styles.count}>{selectedCount} thẻ đã chọn</span>

          <div className={styles.group}>
            <label className={styles.srOnly} htmlFor="bulk-column">
              Chuyển tới cột
            </label>
            <select id="bulk-column" className={styles.select} value={columnId} onChange={(e) => setColumnId(e.target.value)}>
              <option value="">Chuyển tới cột…</option>
              {columns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              disabled={!columnId}
              onClick={() => {
                const column = columns.find((c) => c.id === columnId);
                if (column) onRun({ kind: 'move', columnId: column.id, columnName: column.name });
              }}
            >
              Chuyển
            </Button>
          </div>

          <div className={styles.group}>
            <label className={styles.srOnly} htmlFor="bulk-assignee">
              Giao cho
            </label>
            <select id="bulk-assignee" className={styles.select} value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)}>
              <option value="">Giao cho…</option>
              <option value="none">Chưa giao</option>
              {(members ?? []).map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.user.name}
                </option>
              ))}
            </select>
            <Button
              variant="secondary"
              disabled={!assigneeId}
              onClick={() => {
                const person = members?.find((m) => m.userId === assigneeId)?.user ?? null;
                if (assigneeId === 'none' || person) onRun({ kind: 'assign', assignee: assigneeId === 'none' ? null : person });
              }}
            >
              Giao
            </Button>
          </div>

          <div className={styles.group}>
            <label className={styles.srOnly} htmlFor="bulk-label">
              Thêm nhãn
            </label>
            <select id="bulk-label" className={styles.select} value={labelId} onChange={(e) => setLabelId(e.target.value)}>
              <option value="">Thêm nhãn…</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <Button variant="secondary" disabled={!labelId} onClick={() => onRun({ kind: 'addLabel', labelId })}>
              Thêm
            </Button>
          </div>

          <Button variant="danger" onClick={onRequestDelete}>
            Xóa
          </Button>
          <Button variant="ghost" onClick={onClearSelection}>
            Bỏ chọn
          </Button>
        </div>
      )}
    </div>
  );
}
