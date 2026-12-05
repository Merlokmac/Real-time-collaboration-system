/*
 * Số việc quá hạn / đến hạn hôm nay của người dùng, cho dải nhắc ở trang Dự án.
 *
 * Dữ liệu: MỘT request GET /users/me/tasks?status=open&limit=100, tính tiếp ở client:
 *   - quá hạn      = task.isOverdue (server tính, client không tự tính lại);
 *   - hôm nay      = !isOverdue && dueDateKey(task) === todayKey()   (xem utils/dates.ts)
 * Hai nhóm loại trừ nhau. Cần `!isOverdue` vì server tính isOverdue theo giờ UTC nên từ 07:00 sáng giờ Việt Nam thẻ hạn hôm nay
 * đã bị server coi là quá hạn: không loại trừ thì thẻ đó bị đếm hai lần (ghi ở docs/backend-issues.md).
 *
 * "Ẩn hôm nay": lưu NGÀY đã ẩn (todayKey) qua utils/storage.ts, sang ngày mới giá trị khác nên dải tự hiện lại.
 * Đã ẩn thì không gọi API. Lỗi tải thì im lặng ẩn dải: đây không phải chức năng chính nên không đáng làm phiền người dùng.
 */
import { useCallback, useEffect, useState } from 'react';
import { listMyTasks, MY_TASKS_LIMIT } from '../api/myTasks';
import { dueDateKey, todayKey } from '../utils/dates';
import { readPref, writePref } from '../utils/storage';

const HIDDEN_ON_KEY = 'dueReminderHiddenOn';

const isString = (value: unknown): value is string => typeof value === 'string';

export interface DueSummary {
  overdueCount: number;
  todayCount: number;
  /** Server trả đủ MY_TASKS_LIMIT thẻ: có thể còn thẻ chưa nằm trong kết quả nên số đếm chỉ là "ít nhất" */
  capped: boolean;
}

export function useDueSummary(userId: string) {
  const [hiddenOn, setHiddenOn] = useState<string | null>(() => readPref<string | null>(HIDDEN_ON_KEY, userId, null, isString));
  const [summary, setSummary] = useState<DueSummary | null>(null);

  // Ngày ẩn khác hôm nay (hoặc chưa ẩn) thì mới cần tải
  const hiddenToday = hiddenOn === todayKey();

  useEffect(() => {
    if (hiddenToday) return;
    const controller = new AbortController();
    listMyTasks({ status: 'open', overdue: false }, { signal: controller.signal })
      .then((items) => {
        const today = todayKey();
        setSummary({
          overdueCount: items.filter((t) => t.isOverdue).length,
          todayCount: items.filter((t) => !t.isOverdue && dueDateKey(t) === today).length,
          capped: items.length >= MY_TASKS_LIMIT,
        });
      })
      .catch(() => {
        // Hủy do rời trang hoặc lỗi mạng: đều im lặng, dải đơn giản không hiện
      });
    return () => controller.abort();
  }, [hiddenToday]);

  const hideToday = useCallback(() => {
    const today = todayKey();
    writePref(HIDDEN_ON_KEY, userId, today);
    setHiddenOn(today);
  }, [userId]);

  return { summary: hiddenToday ? null : summary, hideToday };
}
