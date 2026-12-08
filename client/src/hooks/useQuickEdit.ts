/*
 * Sửa nhanh ngay trên thẻ (đổi tên, đặt hạn, giao người): nối giao diện thẻ với `patchTaskOptimistic` của useBoard
 * và lo phần BÁO KẾT QUẢ. Quy tắc version / khóa / hoàn tác nằm hết trong useBoard, ở đây chỉ chọn thông báo:
 *   - 409 (người khác vừa sửa thẻ): KHÔNG ghi đè và KHÔNG sửa luồng xung đột của TaskDetail. Hiện thông báo kèm giá trị
 *     vừa nhập (để khỏi mất công gõ lại), nút "Chép" và nút "Mở thẻ" (?task=<id>) để xem bản mới rồi quyết định.
 *   - 404: thẻ đã bị xóa (useBoard đã bỏ khỏi bảng).
 *   - lỗi khác (mạng, 400...): giá trị đã được hoàn tác về như cũ, báo lỗi.
 */
import { useCallback, useEffect, useState } from 'react';
import { ApiError, getErrorMessage } from '../api/client';
import type { ProjectMember, Task, User } from '../types';
import { formatDueDay } from '../utils/dates';
import type { TaskPatch, TaskPreview } from './useBoard';

/** Một lần sửa nhanh. Ngày dạng YYYY-MM-DD (null = bỏ hạn); người phụ trách null = chưa giao. */
export type QuickEdit =
  | { kind: 'title'; title: string }
  | { kind: 'dueDate'; dueDate: string | null }
  | { kind: 'assignee'; assignee: User | null };

export type QuickEditToast =
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; taskId: string; message: string; label: string; value: string };

/** Danh sách người để chọn; nhận từ useMemberOptions. */
export type QuickEditMember = ProjectMember;

/** Biến một lần sửa thành: dữ liệu gửi server, giá trị hiện tạm, và chữ mô tả giá trị vừa nhập (cho thông báo 409). */
function describeEdit(edit: QuickEdit): { changes: TaskPatch; preview: TaskPreview; label: string; value: string } {
  switch (edit.kind) {
    case 'title':
      return { changes: { title: edit.title }, preview: { title: edit.title }, label: 'Tên thẻ', value: edit.title };
    case 'dueDate':
      return {
        changes: { dueDate: edit.dueDate },
        // Server lưu 00:00 UTC của ngày đã chọn, nên hiện tạm đúng dạng đó (xem utils/dates.ts)
        preview: { dueDate: edit.dueDate ? `${edit.dueDate}T00:00:00.000Z` : null },
        label: 'Hạn',
        value: edit.dueDate ? formatDueDay(edit.dueDate) : 'Bỏ hạn',
      };
    case 'assignee':
      return {
        changes: { assigneeId: edit.assignee?.id ?? null },
        preview: { assigneeId: edit.assignee?.id ?? null, assignee: edit.assignee },
        label: 'Người phụ trách',
        value: edit.assignee?.name ?? 'Chưa giao',
      };
  }
}

export function useQuickEdit(
  patchTaskOptimistic: (taskId: string, changes: TaskPatch, preview: TaskPreview) => Promise<Task>,
) {
  const [toast, setToast] = useState<QuickEditToast | null>(null);

  // Lỗi thường tự ẩn sau 6 giây; thông báo xung đột ở lâu hơn vì người dùng cần thời gian bấm "Chép"
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.kind === 'conflict' ? 20000 : 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const quickEdit = useCallback(
    (task: Task, edit: QuickEdit) => {
      setToast(null);
      const { changes, preview, label, value } = describeEdit(edit);
      patchTaskOptimistic(task.id, changes, preview).catch((err: unknown) => {
        if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
          setToast({ kind: 'conflict', taskId: task.id, message: 'Thẻ vừa được người khác sửa, thay đổi của bạn chưa được lưu.', label, value });
        } else if (err instanceof ApiError && err.code === 'NOT_FOUND') {
          setToast({ kind: 'error', message: 'Thẻ đã bị xóa hoặc bạn không còn quyền.' });
        } else {
          setToast({ kind: 'error', message: `Không lưu được, đã trả về như cũ. ${getErrorMessage(err)}` });
        }
      });
    },
    [patchTaskOptimistic],
  );

  const dismissToast = useCallback(() => setToast(null), []);
  return { toast, quickEdit, dismissToast };
}
