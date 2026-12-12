
import { z } from 'zod';
import { badRequest } from './errors';

export const cursorQuery = z.object({
  cursor: z.string().max(1000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

interface PageCursor {
  createdAt: Date;
  id: string;
}

function decodeCursor(encoded: string): PageCursor {
  try {
    const value: unknown = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    );

    if (
      !Array.isArray(value) ||
      value.length !== 2 ||
      typeof value[0] !== 'string' ||
      typeof value[1] !== 'string'
    ) {
      throw new Error('Invalid cursor');
    }

    const createdAt = new Date(value[0]);

    if (
      !Number.isFinite(createdAt.getTime()) ||
      createdAt.toISOString() !== value[0] ||
      !value[1] ||
      value[1].length > 128
    ) {
      throw new Error('Invalid cursor');
    }

    return { createdAt, id: value[1] };
  } catch {
    throw badRequest('Con trỏ phân trang không hợp lệ');
  }
}

// Phân trang theo createdAt DESC, id DESC; không cần bản ghi mốc còn tồn tại
export function pageCursorWhere(cursor?: string) {
  if (!cursor) return {};

  const { createdAt, id } = decodeCursor(cursor);

  return {
    OR: [
      { createdAt: { lt: createdAt } },
      { createdAt, id: { lt: id } },
    ],
  };
}

// Lấy dư 1 bản ghi để biết còn trang sau hay không
export function toPage<T extends { id: string; createdAt: Date }>(rows: T[], limit: number) {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];

  const nextCursor = hasMore && last
    ? Buffer.from(JSON.stringify([last.createdAt.toISOString(), last.id])).toString('base64url')
    : null;

  return { items, nextCursor };
}
