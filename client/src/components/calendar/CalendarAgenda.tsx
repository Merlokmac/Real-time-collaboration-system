/*
 * Điện thoại (<= 640px): lịch tháng 6×7 quá chật nên chuyển thành DANH SÁCH THEO NGÀY (agenda): chỉ liệt kê các ngày
 * trong tháng có thẻ, mỗi ngày một nhóm. Không có kéo thả (đã chốt); muốn đổi hạn thì dùng nút "⋯" trên thẻ ở view Bảng
 * hoặc mở chi tiết thẻ.
 */
import type { Task } from '../../types';
import { formatDueDay } from '../../utils/dates';
import styles from './CalendarView.module.css';

interface CalendarAgendaProps {
  /** Các ngày trong tháng có thẻ, đã sắp tăng dần: [YYYY-MM-DD, thẻ[]] */
  days: [string, Task[]][];
  todayKey: string;
  onOpenTask: (task: Task) => void;
}

export function CalendarAgenda({ days, todayKey, onOpenTask }: CalendarAgendaProps) {
  if (days.length === 0) return <p className={styles.empty}>Tháng này không có thẻ nào có hạn.</p>;
  return (
    <ol className={styles.agenda}>
      {days.map(([key, tasks]) => (
        <li key={key} className={styles.agendaDay}>
          <h3 className={`${styles.agendaHeading} ${key === todayKey ? styles.agendaToday : ''}`}>
            {formatDueDay(key)}
            {key === todayKey && ' · Hôm nay'}
          </h3>
          <ul className={styles.agendaList}>
            {tasks.map((task) => (
              <li key={task.id}>
                <button type="button" className={`${styles.agendaTask} ${task.isOverdue ? styles.chipOverdue : ''}`} onClick={() => onOpenTask(task)}>
                  {task.title}
                  {task.isOverdue && <span> · Quá hạn</span>}
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}
