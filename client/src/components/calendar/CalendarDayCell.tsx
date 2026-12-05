/*
 * Một ô ngày của lịch tháng: số ngày, tối đa 3 thẻ rồi nút "+N" (mở danh sách đầy đủ của ngày đó).
 * Ô là vùng thả (dnd-kit useDroppable, id "day:YYYY-MM-DD"); khi đang kéo thẻ ngang qua thì ô sáng lên.
 */
import { useDroppable } from '@dnd-kit/core';
import type { Task } from '../../types';
import type { CalendarCell } from '../../utils/calendar';
import { CalendarTaskChip } from './CalendarTaskChip';
import styles from './CalendarView.module.css';

/** Số thẻ tối đa hiện trong một ô trước khi gom thành "+N" */
const MAX_VISIBLE = 3;

export const DAY_DROP_PREFIX = 'day:';

interface CalendarDayCellProps {
  cell: CalendarCell;
  isToday: boolean;
  tasks: Task[];
  savingTaskIds: ReadonlySet<string>;
  onOpenTask: (task: Task) => void;
  /** Bấm "+N": xem mọi thẻ của ngày */
  onShowAll: (dayKey: string) => void;
}

export function CalendarDayCell({ cell, isToday, tasks, savingTaskIds, onOpenTask, onShowAll }: CalendarDayCellProps) {
  const { setNodeRef, isOver } = useDroppable({ id: `${DAY_DROP_PREFIX}${cell.key}` });
  const visible = tasks.slice(0, MAX_VISIBLE);
  const hidden = tasks.length - visible.length;
  const [year, month, day] = cell.key.split('-');

  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={`Ngày ${Number(day)} tháng ${Number(month)} năm ${year}${isToday ? ' (hôm nay)' : ''}, ${tasks.length} thẻ`}
      className={[styles.cell, cell.inMonth ? '' : styles.cellOutside, isToday ? styles.cellToday : '', isOver ? styles.cellOver : '']
        .filter(Boolean)
        .join(' ')}
    >
      <span className={styles.dayNumber}>{cell.day}</span>
      <div className={styles.cellTasks}>
        {visible.map((task) => (
          <CalendarTaskChip key={task.id} task={task} saving={savingTaskIds.has(task.id)} onOpen={onOpenTask} />
        ))}
        {hidden > 0 && (
          <button type="button" className={styles.more} onClick={() => onShowAll(cell.key)}>
            +{hidden} thẻ nữa
          </button>
        )}
      </div>
    </div>
  );
}
