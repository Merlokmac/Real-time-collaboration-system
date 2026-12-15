import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { publicUser } from '../../lib/selects';
import { badRequest, forbidden, notFound } from '../../lib/errors';
import { toPage, pageCursorWhere } from '../../lib/pagination';
import type { Ctx } from '../../middlewares/auth';
import { realtime } from '../../realtime/bridge';
import { ServerEvents } from '../../realtime/events';
import { recordActivity } from '../activity/activity.service';
import { createNotifications, publishNotifications } from '../notifications/notifications.service';

const commentInclude = { author: { select: publicUser } } satisfies Prisma.CommentInclude;

type CommentInput = {
  content: string;
  mentions?: string[];
};

async function assertTask(projectId: string, taskId: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, projectId },
    select: { id: true, title: true, assigneeId: true, createdById: true },
  });
  if (!task) throw notFound('Không tìm thấy công việc');
  return task;
}

// Kiểm tra @Tên là một tên hoàn chỉnh trong nội dung
function textMentions(content: string, name: string) {
  const text = content.toLocaleLowerCase('vi');
  const token = `@${name}`.toLocaleLowerCase('vi');
  let index = text.indexOf(token);

  while (index !== -1) {
    const before = index === 0 || /\s/u.test(content[index - 1]);
    const end = index + token.length;
    const after = end === content.length || /[\s\p{P}]/u.test(content[end]);

    if (before && after) return true;
    index = text.indexOf(token, index + 1);
  }

  return false;
}

// Kiểm tra người được nhắc vẫn là thành viên dự án
async function resolveMentions(projectId: string, body: CommentInput): Promise<string[]> {
  const members = await prisma.projectMember.findMany({
    where: { projectId },
    select: { userId: true, user: { select: { name: true } } },
  });

  const byId = new Map(members.map((m) => [m.userId, m.user.name]));

  if (body.mentions !== undefined) {
    const ids = [...new Set(body.mentions)];

    if (ids.some((id) => !byId.has(id) || !textMentions(body.content, byId.get(id)!))) {
      throw badRequest('Người được nhắc phải là thành viên và xuất hiện trong nội dung');
    }

    return ids;
  }

  // Client cũ chỉ gửi content: không tự đoán khi nhiều người trùng tên
  const nameCounts = new Map<string, number>();

  for (const { user } of members) {
    const name = user.name.toLocaleLowerCase('vi');
    nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }

  return members
    .filter(
      ({ user }) => nameCounts.get(user.name.toLocaleLowerCase('vi')) === 1 && textMentions(body.content, user.name),
    )
    .map((m) => m.userId);
}

// Trả về theo thứ tự mới nhất trước, client đảo lại khi hiển thị
export async function listComments(projectId: string, taskId: string, opts: { cursor?: string; limit: number }) {
  await assertTask(projectId, taskId);
  const rows = await prisma.comment.findMany({
    where: { taskId, ...pageCursorWhere(opts.cursor) },
    include: commentInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: opts.limit + 1,
  });
  return toPage(rows, opts.limit);
}

export async function createComment(
  ctx: Ctx,
  projectId: string,
  taskId: string,
  input: CommentInput & { clientId?: string },
) {
  const task = await assertTask(projectId, taskId);

  if (input.clientId) {
    const existing = await prisma.comment.findUnique({
      where: { authorId_clientId: { authorId: ctx.userId, clientId: input.clientId } },
      include: commentInclude,
    });
    // Client gửi lại do mất mạng: trả về bản đã lưu, không tạo bản thứ hai
    if (existing) return { comment: existing, created: false };
  }

  const mentions = await resolveMentions(projectId, input);

  let comment;
  try {
    comment = await prisma.comment.create({
      data: {
        taskId,
        authorId: ctx.userId,
        content: input.content,
        clientId: input.clientId,
        mentions,
      },
      include: commentInclude,
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002' && input.clientId) {
      const existing = await prisma.comment.findUniqueOrThrow({
        where: { authorId_clientId: { authorId: ctx.userId, clientId: input.clientId } },
        include: commentInclude,
      });
      return { comment: existing, created: false };
    }
    throw err;
  }

  realtime.toProject(projectId, ServerEvents.commentCreated, comment, ctx.socketId);

  await recordActivity({
    projectId,
    actorId: ctx.userId,
    action: 'comment.created',
    entityType: 'task',
    entityId: taskId,
    meta: { title: task.title, commentId: comment.id },
  });

  // Người được nhắc nhận comment.mentioned; người phụ trách/người tạo nhận comment.created nếu chưa được nhắc
  const recipients = [...new Set([task.assigneeId, task.createdById])];
  const notifications = await createNotifications(prisma, [
    ...mentions.map((userId) => ({
      userId,
      actorId: ctx.userId,
      type: 'comment.mentioned' as const,
      projectId,
      taskId,
      meta: { preview: input.content.slice(0, 80) },
    })),
    ...recipients
      .filter((id) => id && !mentions.includes(id))
      .map((userId) => ({
        userId,
        actorId: ctx.userId,
        type: 'comment.created' as const,
        projectId,
        taskId,
        meta: { preview: input.content.slice(0, 80) },
      })),
  ]);

  await publishNotifications(notifications);
  return { comment, created: true };
}

async function loadOwnComment(ctx: Ctx, projectId: string, taskId: string, commentId: string, allowOwner: boolean) {
  const comment = await prisma.comment.findFirst({
    where: { id: commentId, taskId, task: { projectId } },
  });
  if (!comment) throw notFound('Không tìm thấy bình luận');

  if (comment.authorId !== ctx.userId) {
    const isOwner =
      allowOwner && (await prisma.projectMember.count({ where: { projectId, userId: ctx.userId, role: 'OWNER' } })) > 0;
    if (!isOwner) throw forbidden('Bạn chỉ được thao tác với bình luận của mình');
  }
  return comment;
}

export async function updateComment(
  ctx: Ctx,
  projectId: string,
  taskId: string,
  commentId: string,
  input: CommentInput,
) {
  const task = await assertTask(projectId, taskId);
  const before = await loadOwnComment(ctx, projectId, taskId, commentId, false);
  const mentions = await resolveMentions(projectId, input);

  const comment = await prisma.comment.update({
    where: { id: commentId },
    data: { content: input.content, mentions, editedAt: new Date() },
    include: commentInclude,
  });

  realtime.toProject(projectId, ServerEvents.commentUpdated, comment, ctx.socketId);

  await recordActivity({
    projectId,
    actorId: ctx.userId,
    action: 'comment.updated',
    entityType: 'task',
    entityId: taskId,
    meta: { title: task.title, commentId },
  });

  // Chỉ thông báo những người mới được nhắc khi sửa bình luận
  const addedMentions = mentions.filter((id) => !before.mentions.includes(id));
  const notifications = await createNotifications(
    prisma,
    addedMentions.map((userId) => ({
      userId,
      actorId: ctx.userId,
      type: 'comment.mentioned' as const,
      projectId,
      taskId,
      meta: { preview: input.content.slice(0, 80) },
    })),
  );

  await publishNotifications(notifications);
  return comment;
}

export async function deleteComment(ctx: Ctx, projectId: string, taskId: string, commentId: string) {
  const task = await assertTask(projectId, taskId);
  const comment = await loadOwnComment(ctx, projectId, taskId, commentId, true);

  await prisma.comment.delete({ where: { id: commentId } });

  realtime.toProject(projectId, ServerEvents.commentDeleted, { taskId, commentId }, ctx.socketId);

  await recordActivity({
    projectId,
    actorId: ctx.userId,
    action: 'comment.deleted',
    entityType: 'task',
    entityId: taskId,
    meta: { title: task.title, commentId, authorId: comment.authorId },
  });
}
