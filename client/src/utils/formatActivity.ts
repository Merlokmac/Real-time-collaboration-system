/*
 * Đổi một dòng lịch sử hoạt động (ActivityLog) thành câu tiếng Việt.
 *
 * Hàm thuần, phủ ĐỦ 27 `action` mà server ghi (activity.service.ts `logActivity` / `recordActivity`, gồm
 * `task.description_edited` ở collab/persistence.ts) và các nhánh biên của `meta`. Khóa `meta` lấy từ code backend:
 *   project.created {name} · project.updated {name?, description?}
 *   invitation.sent|canceled {inviteeName, inviteeEmail}
 *   member.joined|ownership_transferred {name} · member.removed|left {name, unassignedTaskIds}
 *   column.created|deleted {name} · column.updated|done_changed {name, previousName, isDone} · column.moved {name, toIndex}
 *   task.created {title, columnName} · task.updated {title, changed} · task.moved {title, fromColumn, toColumn}
 *   task.deleted|description_edited {title}
 *   label.created {name} · label.updated {name, previousName, color} · label.deleted {name, taskCount}
 *   comment.created|updated {title, commentId} · comment.deleted {title, commentId, authorId}
 *   checklist.added|checked|unchecked {title, item}
 *
 * `meta` là JSON do server ghi nên không được tin kiểu: mọi trường đọc qua `str` / `num` / `asRecord`, trường thiếu thì
 * bỏ phần câu đó. Action lạ (server thêm sau) hoặc `meta = null` rơi vào câu chung có kèm tên action, KHÔNG bao giờ in
 * "undefined" hay "null".
 *
 * `describeActivity` trả các đoạn để giao diện dựng link vào tên thẻ ({ task }); `formatActivityMessage` là bản chuỗi.
 */
import type { ActivityLog } from '../types';
import { formatDueDay } from './dates';

/** Một đoạn của câu: chuỗi thường, hoặc tên thẻ (`task`) để giao diện biến thành link mở thẻ. */
export type ActivityPart = string | { task: string };

export interface FormatActivityOptions {
  /** Đang hiện trong chi tiết thẻ: không lặp lại tên thẻ ("thẻ này") và không có đoạn link thẻ. */
  inTask?: boolean;
  /** Tên thẻ HIỆN TẠI (ưu tiên hơn `meta.title` là tên lúc ghi log, có thể đã bị đổi). */
  taskTitle?: string;
}

/** 27 action server ghi, theo nhóm. */
export const KNOWN_ACTIONS = [
  'project.created',
  'project.updated',
  'invitation.sent',
  'invitation.canceled',
  'member.joined',
  'member.removed',
  'member.left',
  'member.ownership_transferred',
  'column.created',
  'column.updated',
  'column.done_changed',
  'column.moved',
  'column.deleted',
  'task.created',
  'task.updated',
  'task.moved',
  'task.deleted',
  'task.description_edited',
  'label.created',
  'label.updated',
  'label.deleted',
  'comment.created',
  'comment.updated',
  'comment.deleted',
  'checklist.added',
  'checklist.checked',
  'checklist.unchecked',
] as const;

const ITEM_MAX_LENGTH = 60;

// ---------- Đọc meta an toàn ----------

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Chuỗi không rỗng (đã cắt khoảng trắng), hoặc undefined. */
function str(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;
}

const quote = (text: string) => `“${text}”`;

function shorten(text: string): string {
  return text.length > ITEM_MAX_LENGTH ? `${text.slice(0, ITEM_MAX_LENGTH - 1)}…` : text;
}

/** Hai danh sách có cùng phần tử (không xét thứ tự). */
function sameSet(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x) => b.includes(x));
}

/** Gộp các chuỗi liền nhau để kết quả gọn (giao diện render ít node hơn, test dễ đọc hơn). */
function compact(parts: ActivityPart[]): ActivityPart[] {
  const result: ActivityPart[] = [];
  for (const part of parts) {
    const last = result[result.length - 1];
    if (typeof part === 'string' && typeof last === 'string') result[result.length - 1] = last + part;
    else if (part !== '') result.push(part);
  }
  return result;
}

// ---------- Câu theo từng action ----------

/** Phần câu SAU tên người thực hiện. */
function describeBody(log: ActivityLog, opts: FormatActivityOptions): ActivityPart[] {
  const meta = asRecord(log.meta);
  const name = str(meta.name);
  const title = opts.taskTitle ?? str(meta.title);

  /** "thẻ “Tên”" (có link), "thẻ này" khi đang ở trong chi tiết thẻ, hoặc "một thẻ" nếu không biết tên. */
  const task = (): ActivityPart[] => (opts.inTask ? ['thẻ này'] : title ? ['thẻ ', { task: quote(title) }] : ['một thẻ']);

  switch (log.action) {
    // ----- Dự án -----
    case 'project.created':
      return [name ? `đã tạo dự án ${quote(name)}` : 'đã tạo dự án'];
    case 'project.updated': {
      // meta là đúng input của PATCH (chỉ có trường được gửi), không có tên cũ
      const description = typeof meta.description === 'string';
      if (name && description) return [`đã đổi tên dự án thành ${quote(name)} và cập nhật mô tả`];
      if (name) return [`đã đổi tên dự án thành ${quote(name)}`];
      if (description) return ['đã cập nhật mô tả dự án'];
      return ['đã cập nhật dự án'];
    }

    // ----- Lời mời -----
    case 'invitation.sent':
    case 'invitation.canceled': {
      const invitee = str(meta.inviteeName) ?? str(meta.inviteeEmail) ?? 'một người';
      return [log.action === 'invitation.sent' ? `đã mời ${invitee} tham gia dự án` : `đã hủy lời mời gửi ${invitee}`];
    }

    // ----- Thành viên -----
    case 'member.joined':
      return ['đã tham gia dự án'];
    case 'member.removed':
    case 'member.left': {
      const unassigned = strings(meta.unassignedTaskIds)?.length ?? 0;
      const suffix = unassigned > 0 ? ` (${unassigned} công việc về chưa giao)` : '';
      return [(log.action === 'member.removed' ? `đã xóa ${name ?? 'một thành viên'} khỏi dự án` : 'đã rời dự án') + suffix];
    }
    case 'member.ownership_transferred':
      return [`đã chuyển quyền chủ dự án cho ${name ?? 'một thành viên'}`];

    // ----- Cột -----
    case 'column.created':
      return [name ? `đã tạo cột ${quote(name)}` : 'đã tạo cột'];
    case 'column.updated': {
      const previous = str(meta.previousName);
      if (name && previous && previous !== name) return [`đã đổi tên cột ${quote(previous)} thành ${quote(name)}`];
      return [name ? `đã cập nhật cột ${quote(name)}` : 'đã cập nhật cột'];
    }
    case 'column.done_changed': {
      const column = name ? `cột ${quote(name)}` : 'cột';
      if (meta.isDone === true) return [`đã đánh dấu ${column} là hoàn thành`];
      if (meta.isDone === false) return [`đã bỏ đánh dấu hoàn thành của ${column}`];
      return [`đã đổi trạng thái hoàn thành của ${column}`];
    }
    case 'column.moved': {
      const toIndex = num(meta.toIndex);
      return [`đã di chuyển ${name ? `cột ${quote(name)}` : 'một cột'}${toIndex !== undefined ? ` đến vị trí ${toIndex + 1}` : ''}`];
    }
    case 'column.deleted':
      return [name ? `đã xóa cột ${quote(name)}` : 'đã xóa cột'];

    // ----- Thẻ -----
    case 'task.created': {
      const column = str(meta.columnName);
      return ['đã tạo ', ...task(), column ? ` trong cột ${quote(column)}` : ''];
    }
    case 'task.updated':
      return describeTaskUpdated(meta, task, opts.inTask === true);
    case 'task.moved': {
      const from = str(meta.fromColumn);
      const to = str(meta.toColumn);
      // Kéo trong cùng một cột chỉ đổi thứ tự
      if (from && to && from === to) return ['đã sắp xếp lại vị trí ', ...task(), ` trong cột ${quote(to)}`];
      if (from && to) return ['đã chuyển ', ...task(), ` từ cột ${quote(from)} sang cột ${quote(to)}`];
      if (to) return ['đã chuyển ', ...task(), ` sang cột ${quote(to)}`];
      return ['đã chuyển ', ...task()];
    }
    case 'task.deleted':
      return ['đã xóa ', ...task()];
    case 'task.description_edited':
      return ['đã sửa mô tả ', ...task()];

    // ----- Nhãn -----
    case 'label.created':
      return [name ? `đã tạo nhãn ${quote(name)}` : 'đã tạo nhãn'];
    case 'label.updated': {
      const previous = str(meta.previousName);
      if (name && previous && previous !== name) return [`đã đổi tên nhãn ${quote(previous)} thành ${quote(name)}`];
      // Tên không đổi thì chỉ có thể là đổi màu
      return [name ? `đã đổi màu nhãn ${quote(name)}` : 'đã đổi màu nhãn'];
    }
    case 'label.deleted': {
      const count = num(meta.taskCount);
      return [`${name ? `đã xóa nhãn ${quote(name)}` : 'đã xóa nhãn'}${count !== undefined && count > 0 ? ` (đang gắn ở ${count} thẻ)` : ''}`];
    }

    // ----- Bình luận -----
    case 'comment.created':
      return ['đã bình luận ở ', ...task()];
    case 'comment.updated':
      return ['đã sửa bình luận ở ', ...task()];
    case 'comment.deleted': {
      // Chủ dự án xóa bình luận của người khác thì server ghi authorId
      const authorId = str(meta.authorId);
      const others = authorId !== undefined && authorId !== log.actorId;
      return [others ? 'đã xóa bình luận của thành viên khác ở ' : 'đã xóa bình luận ở ', ...task()];
    }

    // ----- Checklist -----
    case 'checklist.added':
    case 'checklist.checked':
    case 'checklist.unchecked': {
      const item = str(meta.item);
      const what = item ? `mục ${quote(shorten(item))}` : 'một mục';
      if (log.action === 'checklist.added') return [`đã thêm ${what} vào checklist của `, ...task()];
      if (log.action === 'checklist.checked') return [`đã đánh dấu hoàn thành ${what} ở `, ...task()];
      return [`đã bỏ đánh dấu hoàn thành ${what} ở `, ...task()];
    }

    default:
      return [`đã thực hiện một thao tác (${log.action})`];
  }
}

/**
 * task.updated: `meta.changed` là { title?, assignee?, dueDate?, labels? }, mỗi trường { from, to }.
 * Chỉ một thay đổi thì viết thành câu tự nhiên; nhiều thay đổi thì "đã cập nhật thẻ …: a, b". Không còn thay đổi nào
 * đáng kể (changed rỗng, hoặc chỉ có `labels` mà from và to giống nhau) thì "đã cập nhật thẻ".
 */
function describeTaskUpdated(meta: Record<string, unknown>, task: () => ActivityPart[], inTask: boolean): ActivityPart[] {
  const changed = asRecord(meta.changed);
  const clauses: { single: ActivityPart[]; short: string }[] = [];

  if ('title' in changed) {
    const { from, to } = asRecord(changed.title);
    const oldTitle = str(from);
    const newTitle = str(to);
    if (newTitle) {
      const target: ActivityPart = inTask ? quote(newTitle) : { task: quote(newTitle) };
      clauses.push({
        single: ['đã đổi tên thẻ', oldTitle ? ` từ ${quote(oldTitle)}` : '', ' thành ', target],
        short: `đổi tên thành ${quote(newTitle)}`,
      });
    } else {
      clauses.push({ single: ['đã đổi tên ', ...task()], short: 'đổi tên' });
    }
  }

  if ('assignee' in changed) {
    const to = asRecord(changed.assignee).to;
    if (to === null) {
      // Bỏ giao: người phụ trách mới là null
      clauses.push({ single: ['đã bỏ giao ', ...task()], short: 'bỏ giao' });
    } else if (str(to)) {
      clauses.push({ single: ['đã giao ', ...task(), ` cho ${str(to)}`], short: `giao cho ${str(to)}` });
    } else {
      clauses.push({ single: ['đã đổi người phụ trách ', ...task()], short: 'đổi người phụ trách' });
    }
  }

  if ('dueDate' in changed) {
    const to = asRecord(changed.dueDate).to;
    const date = str(to) && !Number.isNaN(Date.parse(str(to) as string)) ? formatDueDay(str(to) as string) : undefined;
    if (to === null) {
      clauses.push({ single: ['đã xóa hạn của ', ...task()], short: 'xóa hạn' });
    } else if (date) {
      clauses.push({ single: ['đã đặt hạn ', ...task(), ` là ${date}`], short: `đặt hạn ${date}` });
    } else {
      clauses.push({ single: ['đã đổi hạn của ', ...task()], short: 'đổi hạn' });
    }
  }

  if ('labels' in changed) {
    const { from, to } = asRecord(changed.labels);
    const before = strings(from);
    const after = strings(to);
    if (before && after) {
      // Server ghi cả khi lưu thẻ mà tập nhãn không đổi: bỏ qua, không phải một thay đổi
      if (!sameSet(before, after)) {
        const added = after.filter((l) => !before.includes(l));
        const removed = before.filter((l) => !after.includes(l));
        const detail = [added.length > 0 ? `thêm ${added.join(', ')}` : '', removed.length > 0 ? `bỏ ${removed.join(', ')}` : '']
          .filter(Boolean)
          .join('; ');
        clauses.push({
          single: ['đã cập nhật nhãn của ', ...task(), detail ? `: ${detail}` : ''],
          short: detail ? `cập nhật nhãn (${detail})` : 'cập nhật nhãn',
        });
      }
    } else if (JSON.stringify(from) !== JSON.stringify(to)) {
      clauses.push({ single: ['đã cập nhật nhãn của ', ...task()], short: 'cập nhật nhãn' });
    }
  }

  if (clauses.length === 0) return ['đã cập nhật ', ...task()];
  if (clauses.length === 1) return clauses[0].single;
  return ['đã cập nhật ', ...task(), `: ${clauses.map((c) => c.short).join(', ')}`];
}

/** Câu đầy đủ ("Huân đã chuyển thẻ …") dạng các đoạn, để giao diện biến tên thẻ thành link. */
export function describeActivity(log: ActivityLog, opts: FormatActivityOptions = {}): ActivityPart[] {
  const actor = str(log.actor?.name) ?? 'Một thành viên';
  return compact([`${actor} `, ...describeBody(log, opts)]);
}

/** Câu đầy đủ dạng chuỗi. */
export function formatActivityMessage(log: ActivityLog, opts: FormatActivityOptions = {}): string {
  return describeActivity(log, opts)
    .map((part) => (typeof part === 'string' ? part : part.task))
    .join('');
}
