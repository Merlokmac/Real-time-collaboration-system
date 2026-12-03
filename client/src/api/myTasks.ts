// API "Việc của tôi": GET /users/me/tasks — thẻ được giao cho mình ở mọi dự án mình còn là thành viên.
import type { MyTask } from '../types';
import { api } from './client';

export type MyTaskStatus = 'open' | 'done' | 'all';

/** Số thẻ tối đa server cho lấy một lần (không có phân trang) */
export const MY_TASKS_LIMIT = 100;

export interface MyTasksFilter {
  /** open = chưa ở cột hoàn thành (mặc định của server), done = đã ở cột hoàn thành, all = tất cả */
  status: MyTaskStatus;
  /**
   * Chỉ thẻ quá hạn. LƯU Ý: khi bật, server BỎ QUA `status` và luôn trả thẻ quá hạn chưa hoàn thành
   * (xem backend-issues.md), nên không kết hợp với status = done.
   */
  overdue: boolean;
}

/** Việc gần hạn nhất lên đầu, việc không có hạn xếp cuối. Tối đa MY_TASKS_LIMIT thẻ. */
export async function listMyTasks(filter: MyTasksFilter, options?: { signal?: AbortSignal }): Promise<MyTask[]> {
  const { items } = await api.get<{ items: MyTask[] }>('/users/me/tasks', {
    query: { status: filter.status, overdue: filter.overdue, limit: MY_TASKS_LIMIT },
    signal: options?.signal,
  });
  return items;
}
