
import { Prisma } from '@prisma/client';
import { prisma, type Db } from '../../lib/prisma';
import { publicUser } from '../../lib/selects';
import { notFound } from '../../lib/errors';
import { toPage, pageCursorWhere } from '../../lib/pagination';
import { realtime } from '../../realtime/bridge';
import { ServerEvents } from '../../realtime/events';

export type NotificationType = 'task.assigned' | 'comment.created' | 'comment.mentioned' | 'invitation.accepted';

export type NotificationDraft = {
  userId: string | null | undefined;
  actorId: string;
  type: NotificationType;
  projectId: string;
  taskId?: string | null;
  meta?: Prisma.InputJsonValue;
};

const notificationInclude = {
  actor: { select: publicUser },
  project: { select: { id: true, name: true } },
  task: { select: { id: true, title: true } },
} satisfies Prisma.NotificationInclude;

export type NotificationRow = Prisma.NotificationGetPayload<{ include: typeof notificationInclude }>;

/**
 * Tạo thông báo bên trong transaction của thao tác chính (giống logActivity).
 * Bỏ qua người không có, tự thông báo cho chính mình và người đã rời dự án.
 */
export async function createNotifications(db: Db, drafts: NotificationDraft[]) {
  const wanted = drafts.filter(
    (d): d is NotificationDraft & { userId: string } => !!d.userId && d.userId !== d.actorId,
  );
  if (wanted.length === 0) return [];

  const members = await db.projectMember.findMany({
    where: { OR: wanted.map((d) => ({ projectId: d.projectId, userId: d.userId })) },
    select: { projectId: true, userId: true },
  });
  const stillMember = new Set(members.map((m) => `${m.projectId}:${m.userId}`));

  const rows: NotificationRow[] = [];
  for (const d of wanted) {
    if (!stillMember.has(`${d.projectId}:${d.userId}`)) continue;
    rows.push(
      await db.notification.create({
        data: {
          userId: d.userId,
          actorId: d.actorId,
          type: d.type,
          projectId: d.projectId,
          taskId: d.taskId ?? null,
          meta: d.meta,
        },
        include: notificationInclude,
      }),
    );
  }
  return rows;
}

export function countUnread(userId: string) {
  return prisma.notification.count({ where: { userId, readAt: null } });
}

// Chỉ đẩy realtime sau khi transaction đã commit; lỗi đẩy tin không được làm hỏng thao tác chính
export async function publishNotifications(rows: NotificationRow[]) {
  for (const notification of rows) {
    try {
      const unreadCount = await countUnread(notification.userId);
      realtime.toUser(notification.userId, ServerEvents.notificationCreated, { notification, unreadCount });
    } catch (err) {
      console.error('Không đẩy được thông báo realtime', err);
    }
  }
}

export async function listNotifications(userId: string, opts: { cursor?: string; limit: number; unreadOnly: boolean }) {
  const rows = await prisma.notification.findMany({
    where: { userId, ...(opts.unreadOnly ? { readAt: null } : {}), ...pageCursorWhere(opts.cursor) },
    include: notificationInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: opts.limit + 1,
  });
  return { ...toPage(rows, opts.limit), unreadCount: await countUnread(userId) };
}

// Đánh dấu đã đọc nhiều lần vẫn chỉ ghi thời điểm của lần đầu
export async function markRead(userId: string, notificationId: string) {
  await prisma.notification.updateMany({
    where: { id: notificationId, userId, readAt: null },
    data: { readAt: new Date() },
  });
  const notification = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    include: notificationInclude,
  });
  if (!notification) throw notFound('Không tìm thấy thông báo');
  return notification;
}

export async function markAllRead(userId: string) {
  const result = await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { updated: result.count };
}

export async function deleteNotification(userId: string, notificationId: string) {
  const result = await prisma.notification.deleteMany({ where: { id: notificationId, userId } });
  if (result.count === 0) throw notFound('Không tìm thấy thông báo');
}
