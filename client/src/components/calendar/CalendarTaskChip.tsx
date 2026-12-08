/*
 * Một thẻ nhỏ trong ô ngày (hoặc trong khung "Chưa có hạn") của view Lịch.
 *
 * Kéo bằng chuột / cảm ứng (dnd-kit useDraggable) sang ô ngày khác để đổi hạn. Đã chốt: KHÔNG có kéo bằng bàn phím
 * trong lịch (không gắn KeyboardSensor); người dùng bàn phím mở thẻ bằng Enter rồi đổi hạn trong chi tiết thẻ.
 * Thẻ đang chờ server (`saving`) bị khóa kéo, để không có hai lần đổi hạn chồng nhau mang cùng `version` cũ.
 */
import { useDraggable } from '@dnd-kit/core';
import type { KeyboardEvent } from 'react';
import type { Task } from '../../types';
import styles from './CalendarView.module.css';

interface CalendarTaskChipProps {
  task: Task;
  saving: boolean;
  onOpen: (task: Task) => void;
  /** Bản nổi trong DragOverlay: chỉ vẽ, không gắn kéo thả */
  overlay?: boolean;
}

export function CalendarTaskChip({ task, saving, onOpen, overlay = false }: CalendarTaskChipProps) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    data: { task },
    disabled: saving || overlay,
  });

  function handleKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(task);
    }
  }

  const className = [
    styles.chip,
    task.isOverdue ? styles.chipOverdue : '',
    isDragging ? styles.chipDragging : '',
    saving ? styles.chipSaving : '',
    overlay ? styles.chipOverlay : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={overlay ? undefined : setNodeRef}
      {...(overlay ? {} : attributes)}
      {...(overlay ? {} : listeners)}
      // Không có KeyboardSensor nên `attributes` chỉ có tác dụng trợ năng; ghi đè mô tả cho đúng thực tế
      aria-roledescription="thẻ, kéo bằng chuột để đổi hạn"
      aria-describedby={undefined}
      role="button"
      tabIndex={overlay ? -1 : 0}
      className={className}
      aria-busy={saving || undefined}
      title={task.title}
      onClick={() => onOpen(task)}
      onKeyDown={handleKeyDown}
    >
      {task.title}
      {saving && <span className={styles.chipSavingText}> …</span>}
    </div>
  );
}
