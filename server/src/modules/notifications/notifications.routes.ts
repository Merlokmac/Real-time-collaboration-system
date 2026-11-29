import { Router } from 'express';
import { z } from 'zod';
import { cursorQuery } from '../../lib/pagination';
import { currentUserId } from '../../middlewares/auth';
import * as notifications from './notifications.service';

// /api/notifications, thông báo của chính người đăng nhập
export const notificationsRouter = Router();

const listQuery = cursorQuery.extend({
  unread: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

const idOf = (req: { params: Record<string, unknown> }) => String(req.params.notificationId);

notificationsRouter.get('/', async (req, res) => {
  const { unread, ...page } = listQuery.parse(req.query);
  res.json(await notifications.listNotifications(currentUserId(req), { ...page, unreadOnly: unread }));
});

notificationsRouter.get('/unread-count', async (req, res) => {
  res.json({ count: await notifications.countUnread(currentUserId(req)) });
});

notificationsRouter.post('/read-all', async (req, res) => {
  res.json(await notifications.markAllRead(currentUserId(req)));
});

notificationsRouter.patch('/:notificationId/read', async (req, res) => {
  res.json({ notification: await notifications.markRead(currentUserId(req), idOf(req)) });
});

notificationsRouter.delete('/:notificationId', async (req, res) => {
  await notifications.deleteNotification(currentUserId(req), idOf(req));
  res.status(204).end();
});
