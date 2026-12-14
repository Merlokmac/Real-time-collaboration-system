/*
 * Dải nhắc việc ở đầu trang Dự án: "Bạn có X việc quá hạn, Y việc đến hạn hôm nay".
 * Không có việc nào cần nhắc (hoặc đã ẩn hôm nay, hoặc lỗi tải) thì không render gì, thay vì hiện "0 việc".
 * Bấm dải → trang Việc của tôi (đã lọc quá hạn nếu có việc quá hạn).
 */
import { Link } from 'react-router-dom';
import { MY_TASKS_LIMIT } from '../../api/myTasks';
import { useAuth } from '../../hooks/useAuth';
import { useDueSummary } from '../../hooks/useDueSummary';
import styles from './DueReminderBanner.module.css';

export function DueReminderBanner() {
  const { user } = useAuth();
  const { summary, hideToday } = useDueSummary(user?.id ?? '');

  if (!summary || (summary.overdueCount === 0 && summary.todayCount === 0)) return null;

  // Chạm trần: số đếm chỉ là "ít nhất" nên thêm "≥"
  const atLeast = summary.capped ? '≥ ' : '';
  const parts: string[] = [];
  if (summary.overdueCount > 0) parts.push(`${atLeast}${summary.overdueCount} việc quá hạn`);
  if (summary.todayCount > 0) parts.push(`${atLeast}${summary.todayCount} việc đến hạn hôm nay`);

  return (
    <section className={styles.banner} aria-label="Nhắc việc">
      <Link to={summary.overdueCount > 0 ? '/my-tasks?overdue=1' : '/my-tasks'} className={styles.text}>
        <strong>Bạn có {parts.join(', ')}.</strong>
        <span className={styles.action}>Xem việc của tôi →</span>
      </Link>
      {summary.capped && (
        <span className={styles.note}>Chỉ đếm trong {MY_TASKS_LIMIT} việc gần hạn nhất nên có thể còn nhiều hơn.</span>
      )}
      <button type="button" className={styles.hide} onClick={hideToday}>
        Ẩn hôm nay
      </button>
    </section>
  );
}
