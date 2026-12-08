/*
 * Chế độ xem Lịch: lịch tháng 6×7 (tuần bắt đầu thứ Hai), mỗi thẻ có hạn hiện ở đúng ô ngày của hạn; khung bên phải
 * liệt kê thẻ "Chưa có hạn". Kéo một thẻ sang ô ngày khác để đổi hạn.
 *
 * Dữ liệu: dùng CHÍNH `board` của useBoard (như view Danh sách), nên realtime và bộ lọc ở server tự áp dụng; bảng đang
 * lọc thì lịch chỉ có thẻ khớp (hiện dòng "Đang lọc").
 *
 * Ngày (xem utils/dates.ts, utils/calendar.ts): ô của thẻ = `dueDateKey(task)` (10 ký tự đầu của dueDate, đúng ngày người
 * dùng đã chọn vì server lưu 00:00 UTC); ô "Hôm nay" = `todayKey()` (ngày theo giờ máy). Cả hai là chuỗi YYYY-MM-DD
 * nên so sánh bằng ===, không phụ thuộc múi giờ.
 *
 * Kéo thả: @dnd-kit/core (đã có sẵn). Thả vào ô ngày → `onSetDueDate` → useBoard.patchTaskOptimistic (khóa thẻ khi đang
 * lưu, hoàn tác khi lỗi, 409 báo kèm nút "Mở thẻ"). Đã chốt: không có kéo bằng bàn phím trong lịch (Enter mở thẻ,
 * đổi hạn trong chi tiết thẻ); điện thoại dùng danh sách theo ngày (CalendarAgenda), không kéo thả.
 */
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useEffect, useMemo, useState } from 'react';
import type { Board, Task } from '../../types';
import { buildMonthGrid, formatMonthTitle, groupTasksByDay, monthOfDay, shiftMonth } from '../../utils/calendar';
import { dueDateKey, formatDueDay, todayKey } from '../../utils/dates';
import { setBoardDragging } from '../../utils/overlayState';
import { Modal } from '../common/Modal';
import { CalendarAgenda } from './CalendarAgenda';
import { CalendarDayCell, DAY_DROP_PREFIX } from './CalendarDayCell';
import { CalendarTaskChip } from './CalendarTaskChip';
import styles from './CalendarView.module.css';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

interface CalendarViewProps {
  board: Board;
  /** Tháng đang xem (YYYY-MM) trên URL; null = tháng hiện tại */
  month: string | null;
  onMonthChange: (month: string) => void;
  onOpenTask: (task: Task) => void;
  /** Đổi hạn của thẻ sang ngày `dayKey` (YYYY-MM-DD) */
  onSetDueDate: (task: Task, dayKey: string) => void;
  savingTaskIds: ReadonlySet<string>;
  /** Bảng đang lọc: chỉ hiện thẻ khớp */
  filtered: boolean;
  /** Điện thoại: danh sách theo ngày, không kéo thả */
  agenda: boolean;
}

export function CalendarView({ board, month, onMonthChange, onOpenTask, onSetDueDate, savingTaskIds, filtered, agenda }: CalendarViewProps) {
  const today = todayKey();
  const shownMonth = month ?? monthOfDay(today);
  const [dayModalKey, setDayModalKey] = useState<string | null>(null);
  const [dragging, setDragging] = useState<Task | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  // Báo cho phím tắt toàn trang biết đang kéo (giống Board)
  useEffect(() => {
    setBoardDragging(dragging !== null);
    return () => setBoardDragging(false);
  }, [dragging]);

  const { byDay, noDue } = useMemo(() => groupTasksByDay(board.columns.flatMap((c) => c.tasks.map((task) => ({ task })))), [board]);
  const cells = useMemo(() => buildMonthGrid(shownMonth), [shownMonth]);
  // Danh sách theo ngày cho điện thoại: chỉ các ngày THUỘC tháng đang xem có thẻ
  const agendaDays = useMemo(
    () =>
      [...byDay.entries()]
        .filter(([key]) => monthOfDay(key) === shownMonth)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, items]): [string, Task[]] => [key, items.map((i) => i.task)]),
    [byDay, shownMonth],
  );

  function handleDragStart({ active }: DragStartEvent) {
    setDragging((active.data.current as { task: Task } | undefined)?.task ?? null);
  }

  function handleDragEnd({ active, over }: DragEndEvent) {
    setDragging(null);
    const task = (active.data.current as { task: Task } | undefined)?.task;
    const overId = over ? String(over.id) : '';
    if (!task || !overId.startsWith(DAY_DROP_PREFIX)) return; // thả ra ngoài = hủy
    const dayKey = overId.slice(DAY_DROP_PREFIX.length);
    // Thả lại đúng ngày cũ → không gọi API
    if (dayKey !== dueDateKey(task)) onSetDueDate(task, dayKey);
  }

  const dayModalTasks = dayModalKey ? (byDay.get(dayModalKey) ?? []).map((i) => i.task) : [];

  const header = (
    <div className={styles.header}>
      <button type="button" className={styles.navButton} onClick={() => onMonthChange(shiftMonth(shownMonth, -1))} aria-label="Tháng trước">
        ‹
      </button>
      <h2 className={styles.monthTitle} aria-live="polite">
        {formatMonthTitle(shownMonth)}
      </h2>
      <button type="button" className={styles.navButton} onClick={() => onMonthChange(shiftMonth(shownMonth, 1))} aria-label="Tháng sau">
        ›
      </button>
      <button type="button" className={styles.todayButton} onClick={() => onMonthChange(monthOfDay(today))}>
        Hôm nay
      </button>
    </div>
  );

  const filterNote = filtered && (
    <p className={styles.filterNote} role="status">
      Đang lọc: lịch chỉ hiện các thẻ khớp bộ lọc.
    </p>
  );

  if (agenda) {
    return (
      <div className={styles.wrap}>
        {header}
        {filterNote}
        <CalendarAgenda days={agendaDays} todayKey={today} onOpenTask={onOpenTask} />
        <section className={styles.noDue} aria-label="Chưa có hạn">
          <h3 className={styles.noDueTitle}>Chưa có hạn ({noDue.length})</h3>
          <ul className={styles.agendaList}>
            {noDue.map(({ task }) => (
              <li key={task.id}>
                <button type="button" className={styles.agendaTask} onClick={() => onOpenTask(task)}>
                  {task.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      {header}
      {filterNote}
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          screenReaderInstructions: {
            draggable: 'Nhấn Enter để mở thẻ. Muốn đổi hạn bằng bàn phím, mở thẻ rồi sửa hạn trong chi tiết thẻ.',
          },
        }}
      >
        <div className={styles.layout}>
          <div className={styles.gridWrap}>
            <div className={styles.weekdays} aria-hidden="true">
              {WEEKDAYS.map((name) => (
                <span key={name}>{name}</span>
              ))}
            </div>
            <div className={styles.grid}>
              {cells.map((cell) => (
                <CalendarDayCell
                  key={cell.key}
                  cell={cell}
                  isToday={cell.key === today}
                  tasks={(byDay.get(cell.key) ?? []).map((i) => i.task)}
                  savingTaskIds={savingTaskIds}
                  onOpenTask={onOpenTask}
                  onShowAll={setDayModalKey}
                />
              ))}
            </div>
          </div>

          <aside className={styles.noDue} aria-label="Chưa có hạn">
            <h3 className={styles.noDueTitle}>Chưa có hạn ({noDue.length})</h3>
            <p className={styles.noDueHint}>Kéo một thẻ vào ngày trong lịch để đặt hạn.</p>
            <div className={styles.noDueList}>
              {noDue.map(({ task }) => (
                <CalendarTaskChip key={task.id} task={task} saving={savingTaskIds.has(task.id)} onOpen={onOpenTask} />
              ))}
            </div>
          </aside>
        </div>

        {/* Không hiệu ứng thả: thẻ nhảy sang ô khác (hoặc về chỗ cũ khi lỗi) nên bản nổi không có "chỗ đáp" ổn định để bay tới */}
        <DragOverlay dropAnimation={null}>{dragging && <CalendarTaskChip task={dragging} saving={false} onOpen={onOpenTask} overlay />}</DragOverlay>
      </DndContext>

      {dayModalKey && (
        <Modal title={`Thẻ có hạn ngày ${formatDueDay(dayModalKey)}`} onClose={() => setDayModalKey(null)}>
          <ul className={styles.agendaList}>
            {dayModalTasks.map((task) => (
              <li key={task.id}>
                <button
                  type="button"
                  className={`${styles.agendaTask} ${task.isOverdue ? styles.chipOverdue : ''}`}
                  onClick={() => {
                    setDayModalKey(null);
                    onOpenTask(task);
                  }}
                >
                  {task.title}
                  {task.isOverdue && <span> · Quá hạn</span>}
                </button>
              </li>
            ))}
            {dayModalTasks.length === 0 && <li>Không còn thẻ nào trong ngày này.</li>}
          </ul>
        </Modal>
      )}
    </div>
  );
}
