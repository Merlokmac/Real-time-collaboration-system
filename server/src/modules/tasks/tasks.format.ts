
import { Prisma } from '@prisma/client';
import { publicUser } from '../../lib/selects';

export const taskInclude = {
  assignee: { select: publicUser },
  labels: { include: { label: true } },
  column: { select: { isDone: true } },
} satisfies Prisma.TaskInclude;

export type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

export function formatTask(task: TaskRow, now = new Date()) {
  const { labels, column, ...rest } = task;
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  return {
    ...rest,
    labels: labels.map((l) => l.label),
    // Chỉ quá hạn khi ngày hạn trước ngày hiện tại và chưa hoàn thành
    isOverdue: !!task.dueDate && task.dueDate < today && !column.isDone,
  };
}

export type TaskDto = ReturnType<typeof formatTask>;
