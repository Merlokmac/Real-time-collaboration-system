/*
 * Bộ lọc của trang "Việc của tôi" ⇄ query string (?status=open|done|all&overdue=1). Hàm thuần, như boardFilter.ts.
 *
 * Quy tắc: `overdue` và status = 'done' loại trừ nhau (việc đã hoàn thành không thể quá hạn, và server còn bỏ qua
 * `status` khi overdue=true). normalizeMyTasksFilter là chỗ DUY NHẤT áp quy tắc đó: đọc URL và ghi URL đều đi qua nó,
 * nên URL gõ tay `?status=done&overdue=1` cũng được sửa thành `?status=done`.
 */
import type { MyTaskStatus, MyTasksFilter } from '../api/myTasks';

export const DEFAULT_MY_TASKS_STATUS: MyTaskStatus = 'open';

const STATUSES: readonly MyTaskStatus[] = ['open', 'done', 'all'];

export function normalizeMyTasksFilter(filter: MyTasksFilter): MyTasksFilter {
  return filter.status === 'done' ? { status: 'done', overdue: false } : filter;
}

/** Giá trị lạ trên URL rơi về mặc định thay vì gửi lên server (sẽ bị 400). */
export function parseMyTasksFilter(params: URLSearchParams): MyTasksFilter {
  const rawStatus = params.get('status');
  const status = STATUSES.find((s) => s === rawStatus) ?? DEFAULT_MY_TASKS_STATUS;
  const overdueParam = params.get('overdue');
  return normalizeMyTasksFilter({ status, overdue: overdueParam === '1' || overdueParam === 'true' });
}

/** Ghi bộ lọc vào `params` (giữ nguyên tham số khác). Giá trị mặc định không ghi để URL gọn. */
export function writeMyTasksFilter(params: URLSearchParams, filter: MyTasksFilter): void {
  const { status, overdue } = normalizeMyTasksFilter(filter);
  if (status === DEFAULT_MY_TASKS_STATUS) params.delete('status');
  else params.set('status', status);
  if (overdue) params.set('overdue', '1');
  else params.delete('overdue');
}
