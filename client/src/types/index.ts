/*
 * Kiểu dữ liệu khớp server/docs/API.md và code backend (prisma/schema.prisma, lib/selects.ts).
 * Mọi mốc thời gian là chuỗi ISO 8601 (JSON không có kiểu Date), ví dụ "2026-10-20T00:00:00.000Z".
 */

/** Chuỗi thời gian ISO 8601 do server trả về */
export type IsoDateString = string;

// ---------- Người dùng ----------

/** Thông tin công khai của người dùng (publicUser ở backend) */
export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

// ---------- Dự án ----------

export type ProjectRole = 'OWNER' | 'MEMBER';

/** Một dòng trong GET /projects */
export interface ProjectSummary {
  id: string;
  name: string;
  description: string;
  role: ProjectRole;
  memberCount: number;
  updatedAt: IsoDateString;
}

/** GET /projects/:projectId — có role của người đang đăng nhập */
export interface Project {
  id: string;
  name: string;
  description: string;
  createdById: string;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
  memberCount: number;
  role: ProjectRole;
}

export interface ProjectMember {
  userId: string;
  role: ProjectRole;
  joinedAt: IsoDateString;
  user: User;
}

// ---------- Bảng ----------

export interface Column {
  id: string;
  projectId: string;
  name: string;
  position: number;
  /** Cột "hoàn thành": thẻ trong cột này không bị tính là quá hạn */
  isDone: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface Label {
  id: string;
  projectId: string;
  name: string;
  /** Dạng "#RRGGBB" */
  color: string;
  createdAt: IsoDateString;
}

export interface Task {
  id: string;
  projectId: string;
  columnId: string;
  title: string;
  /** Bản text của mô tả Yjs, chỉ để hiển thị. Không sửa qua REST. */
  descriptionText: string;
  position: number;
  assigneeId: string | null;
  assignee: User | null;
  dueDate: IsoDateString | null;
  labels: Label[];
  createdById: string;
  /** Tăng mỗi lần sửa; phải gửi kèm khi PATCH để phát hiện xung đột */
  version: number;
  /** Server tính: quá hạn và chưa nằm trong cột isDone */
  isOverdue: boolean;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

export interface BoardColumn extends Column {
  tasks: Task[];
}

/** GET /projects/:projectId/board */
export interface Board {
  columns: BoardColumn[];
  labels: Label[];
  /** true nếu đang áp dụng bộ lọc (danh sách thẻ không đầy đủ) */
  filtered: boolean;
}

/** Một dòng của GET /users/me/tasks: thẻ kèm dự án và cột chứa nó */
export interface MyTask extends Task {
  project: { id: string; name: string };
  column: { id: string; name: string; isDone: boolean };
}

/** Thứ tự thẻ trong từng cột, trả về sau khi kéo thẻ */
export interface ColumnTaskOrder {
  columnId: string;
  taskIds: string[];
}

// ---------- Chat ----------

export interface Message {
  id: string;
  projectId: string;
  authorId: string;
  author: User;
  content: string;
  clientId: string | null;
  createdAt: IsoDateString;
}

// ---------- Bình luận ----------

export interface Comment {
  id: string;
  taskId: string;
  authorId: string;
  author: User;
  content: string;
  clientId: string | null;
  editedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

// ---------- Checklist (việc con trong thẻ) ----------

/** Một mục trong danh sách việc cần làm của thẻ (server/prisma/schema.prisma `ChecklistItem`) */
export interface ChecklistItem {
  id: string;
  taskId: string;
  content: string;
  isDone: boolean;
  position: number;
  createdAt: IsoDateString;
  updatedAt: IsoDateString;
}

/** Phản hồi chung của API checklist (`GET`, `POST`, `PATCH`, `move`, `DELETE`) */
export interface ChecklistSummary {
  items: ChecklistItem[];
  total: number;
  done: number;
}


// ---------- Lịch sử hoạt động ----------

/** Loại đối tượng của một dòng lịch sử (activity.service.ts `ActivityInput.entityType`) */
export type ActivityEntityType = 'project' | 'member' | 'invitation' | 'column' | 'task' | 'label' | 'comment';

/**
 * Một dòng lịch sử hoạt động của dự án (GET /projects/:id/activity và sự kiện `activity:created`).
 * Bình luận và checklist ghi với entityType `task` (entityId = id thẻ) nên lọc theo thẻ lấy được cả hai.
 */
export interface ActivityLog {
  id: string;
  projectId: string;
  actorId: string;
  actor: User;
  /** Ví dụ "task.moved"; giữ `string` để không vỡ khi backend thêm action mới */
  action: string;
  entityType: ActivityEntityType;
  entityId: string;
  /** Dữ liệu kèm theo, tùy action (xem utils/formatActivity.ts); có thể null */
  meta: Record<string, unknown> | null;
  createdAt: IsoDateString;
}

// ---------- Thông báo ----------

/**
 * Các loại thông báo backend hiện sinh ra (notifications.service.ts `NotificationType`).
 * `comment.mentioned` CHƯA có ở server: client làm sẵn phần hiển thị để khi backend thêm (backend-issues.md mục 21)
 * thì chuông thông báo hiện đúng, không cần sửa thêm.
 */
export type NotificationType = 'task.assigned' | 'comment.created' | 'comment.mentioned' | 'invitation.accepted';

/**
 * Một thông báo của người đăng nhập (GET /notifications và sự kiện `notification:created`).
 * `readAt = null` là chưa đọc; giữ `type` chấp nhận thêm `string` để fallback an toàn khi backend mở rộng.
 */
export interface NotificationItem {
  id: string;
  userId: string;
  actorId: string;
  type: NotificationType | (string & {});
  projectId: string;
  taskId: string | null;
  meta: Record<string, unknown> | null;
  readAt: IsoDateString | null;
  createdAt: IsoDateString;
  actor: User;
  project: { id: string; name: string };
  task: { id: string; title: string } | null;
}

/** Trang thông báo trả về từ GET /notifications (kèm tổng số chưa đọc hiện tại của tài khoản) */
export interface NotificationPage extends Paginated<NotificationItem> {
  unreadCount: number;
}

// ---------- Thống kê dự án ----------

export interface ProjectStatsColumn {
  columnId: string;
  name: string;
  isDone: boolean;
  count: number;
}

export interface ProjectStatsAssignee {
  userId: string;
  name: string;
  avatarUrl: string | null;
  total: number;
  done: number;
  overdue: number;
}

/** Số liệu thống kê toàn dự án (GET /projects/:projectId/stats) */
export interface ProjectStats {
  total: number;
  done: number;
  overdue: number;
  /** Số thẻ chưa xong có hạn từ hiện tại đến 7 ngày tới */
  dueSoon: number;
  unassigned: number;
  /** 0..100 (server đã làm tròn) */
  completionRate: number;
  byColumn: ProjectStatsColumn[];
  byAssignee: ProjectStatsAssignee[];
}

/** Danh sách phân trang cursor: mới nhất trước, nextCursor = null là hết */
export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

// ---------- Lỗi ----------

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'BAD_REQUEST'
  | 'BAD_JSON'
  | 'UNAUTHORIZED'
  | 'INVALID_CREDENTIALS'
  | 'WRONG_PASSWORD'
  | 'SAME_PASSWORD'
  | 'TOO_MANY_REQUESTS'
  | 'INVALID_IMAGE'
  | 'FILE_TOO_LARGE'
  | 'PAYLOAD_TOO_LARGE'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'EMAIL_TAKEN'
  | 'VERSION_CONFLICT'
  | 'COLUMN_NOT_EMPTY'
  | 'ALREADY_MEMBER'
  | 'ALREADY_INVITED'
  | 'DUPLICATE'
  | 'BUSY'
  | 'INTERNAL';

/**
 * Với VALIDATION_ERROR, details là lỗi theo từng trường (zod flatten().fieldErrors),
 * ví dụ { "email": ["Email không hợp lệ"], "password": ["Mật khẩu tối thiểu 8 ký tự"] }
 */
export type FieldErrors = Record<string, string[] | undefined>;

/** Thân phản hồi lỗi của server */
export interface ApiErrorBody {
  error: {
    // Giữ `string` để không vỡ khi backend thêm mã lỗi mới
    code: ApiErrorCode | (string & {});
    message: string;
    details?: unknown;
  };
}
