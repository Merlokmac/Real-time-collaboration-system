# API backend

Tất cả đường dẫn bắt đầu bằng `/api`. Xác thực bằng cookie phiên `kanban.sid`, nên client phải gửi kèm cookie (`credentials: 'include'` với fetch, `withCredentials: true` với axios).

Client nên gửi header `x-socket-id: <socket.id>` khi gọi API. Khi có header này, server không phát lại sự kiện cho chính socket vừa thao tác (trừ `task:moved` và `column:reordered`, hai sự kiện này luôn gửi cho mọi socket).

## Định dạng lỗi

```json
{ "error": { "code": "VERSION_CONFLICT", "message": "Công việc đã được người khác cập nhật", "details": {} } }
```

| HTTP | code thường gặp                                                                                                 |
| ---- | --------------------------------------------------------------------------------------------------------------- |
| 400  | `VALIDATION_ERROR` (details là lỗi theo từng trường), `BAD_REQUEST`, `BAD_JSON`                                 |
| 401  | `UNAUTHORIZED`, `INVALID_CREDENTIALS`                                                                           |
| 403  | `FORBIDDEN`                                                                                                     |
| 404  | `NOT_FOUND` (cũng trả khi không phải thành viên dự án)                                                          |
| 409  | `EMAIL_TAKEN`, `VERSION_CONFLICT`, `COLUMN_NOT_EMPTY`, `ALREADY_MEMBER`, `ALREADY_INVITED`, `DUPLICATE`, `BUSY` |
| 413  | `PAYLOAD_TOO_LARGE` (body lớn hơn 1MB)                                                                          |
| 429  | `TOO_MANY_REQUESTS` (sai đăng nhập/đăng ký quá 10 lần trong 15 phút)                                            |

## Kiểm tra server

`GET /api/health` trả `{ "ok": true, "db": "up" }`. Nếu mất kết nối database thì trả 503 `{ "ok": false, "db": "down" }`.

## Tài khoản

| Method | Path               | Body                                                                                 | Trả về                                 |
| ------ | ------------------ | ------------------------------------------------------------------------------------ | -------------------------------------- |
| POST   | `/auth/register`   | `{ email, password (>=8), name }`                                                    | 201 `{ user }`                         |
| POST   | `/auth/login`      | `{ email, password }`                                                                | `{ user }`                             |
| POST   | `/auth/logout`     |                                                                                      | 204                                    |
| GET    | `/auth/me`         |                                                                                      | `{ user }`                             |
| PATCH  | `/auth/password`   | `{ currentPassword, newPassword (>=8) }`                                             | `{ revokedSessions }`                  |
| POST   | `/auth/logout-all` |                                                                                      | `{ revokedSessions }`                  |
| PATCH  | `/users/me`        | `{ name?, avatarUrl? }`                                                              | `{ user }`                             |
| POST   | `/users/me/avatar` | `multipart/form-data`, trường `avatar` (png, jpg, gif, webp, tối đa 2MB)             | `{ user }`                             |
| DELETE | `/users/me/avatar` |                                                                                      | `{ user }` (`avatarUrl` về `null`)     |
| GET    | `/users/me/tasks`  | `?status=open\|done\|all` (mặc định `open`), `?overdue=true`, `?limit=` (tối đa 100) | `{ items: [task + project + column] }` |

Đổi mật khẩu (`PATCH /auth/password`): sai mật khẩu hiện tại trả `400 WRONG_PASSWORD`, mật khẩu mới trùng mật khẩu cũ trả `400 SAME_PASSWORD`; sai nhiều lần cũng bị tính vào giới hạn `429` của đăng nhập. Đổi xong, phiên đang dùng được giữ lại, mọi phiên đăng nhập khác của tài khoản bị xóa. `POST /auth/logout-all` làm đúng việc xóa các phiên khác đó mà không đổi mật khẩu. `revokedSessions` là số phiên khác đã bị đăng xuất. Các socket đang mở ở thiết bị bị đăng xuất chỉ mất kết nối khi chúng tự ngắt hoặc kết nối lại.

Ảnh tải lên có `avatarUrl` dạng `/api/uploads/avatars/<tên-file>`, dùng thẳng làm `src` của thẻ `<img>` (đi qua proxy `/api` của Vite). Đổi ảnh hoặc xóa ảnh thì file cũ trên server bị xóa. Lỗi riêng: `400 INVALID_IMAGE` (không phải ảnh), `413 FILE_TOO_LARGE` (quá 2MB).

Ví dụ phía client:

```ts
const form = new FormData();
form.append('avatar', file);
await fetch('/api/users/me/avatar', { method: 'POST', body: form, credentials: 'include' });
```

## Dự án

| Method | Path                   | Quyền      | Body / Query                           | Trả về                                                                 |
| ------ | ---------------------- | ---------- | -------------------------------------- | ---------------------------------------------------------------------- |
| GET    | `/projects`            |            | `?q=`                                  | `{ items: [{ id, name, description, role, memberCount, updatedAt }] }` |
| POST   | `/projects`            |            | `{ name, description? }`               | 201 `{ project }` (kèm 3 cột mặc định)                                 |
| GET    | `/projects/:projectId` | thành viên |                                        | `{ project }` (có `role` của mình)                                     |
| PATCH  | `/projects/:projectId` | chủ        | `{ name?, description? }`              | `{ project }`                                                          |
| DELETE | `/projects/:projectId` | chủ        | `{ confirmName }` phải trùng tên dự án | 204                                                                    |

## Thành viên và lời mời

| Method | Path                                              | Quyền                       | Body                           | Trả về                                          |
| ------ | ------------------------------------------------- | --------------------------- | ------------------------------ | ----------------------------------------------- |
| GET    | `/projects/:projectId/members`                    | thành viên                  |                                | `{ items: [{ userId, role, joinedAt, user }] }` |
| DELETE | `/projects/:projectId/members/:userId`            | chủ                         |                                | 204                                             |
| POST   | `/projects/:projectId/members/leave`              | thành viên (không phải chủ) |                                | 204                                             |
| POST   | `/projects/:projectId/members/transfer-ownership` | chủ                         | `{ userId }`                   | `{ items }`                                     |
| GET    | `/projects/:projectId/invitations`                | chủ                         |                                | lời mời đang chờ                                |
| POST   | `/projects/:projectId/invitations`                | chủ                         | `{ email }` (email đã đăng ký) | 201 `{ invitation }`                            |
| DELETE | `/projects/:projectId/invitations/:invitationId`  | chủ                         |                                | 204                                             |
| GET    | `/invitations`                                    |                             |                                | lời mời đang chờ của mình                       |
| POST   | `/invitations/:id/accept`                         | người được mời              |                                | `{ projectId, status }`                         |
| POST   | `/invitations/:id/decline`                        | người được mời              |                                | `{ projectId, status }`                         |

Lời mời hết hạn sau 7 ngày.

## Bảng, cột, công việc (mọi thành viên)

| Method | Path                                          | Body / Query                                            | Trả về                                                                                           |
| ------ | --------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| GET    | `/projects/:projectId/board`                  | `?q=&assigneeId=<id hoặc none>&labelId=&overdue=true`   | `{ columns: [{ ...column, tasks: [...] }], labels, filtered }`                                   |
| POST   | `/projects/:projectId/columns`                | `{ name, isDone? }`                                     | 201 `{ column }`                                                                                 |
| PATCH  | `/projects/:projectId/columns/:columnId`      | `{ name?, isDone? }`                                    | `{ column }`                                                                                     |
| POST   | `/projects/:projectId/columns/:columnId/move` | `{ toIndex }`                                           | `{ columnIds }`                                                                                  |
| DELETE | `/projects/:projectId/columns/:columnId`      |                                                         | 204, cột phải trống                                                                              |
| POST   | `/projects/:projectId/tasks`                  | `{ columnId, title, assigneeId?, dueDate?, labelIds? }` | 201 `{ task }`                                                                                   |
| GET    | `/projects/:projectId/tasks/:taskId`          |                                                         | `{ task }`                                                                                       |
| PATCH  | `/projects/:projectId/tasks/:taskId`          | `{ version, title?, assigneeId?, dueDate?, labelIds? }` | `{ task }` hoặc 409                                                                              |
| POST   | `/projects/:projectId/tasks/:taskId/move`     | `{ toColumnId, toIndex }`                               | `{ task, columns: [{ columnId, taskIds }] }`                                                     |
| DELETE | `/projects/:projectId/tasks/:taskId`          |                                                         | 204                                                                                              |
| GET    | `/projects/:projectId/stats`                  |                                                         | `{ stats: { total, done, overdue, dueSoon, unassigned, completionRate, byColumn, byAssignee } }` |

Một task trả về có dạng:

```json
{
  "id": "...",
  "projectId": "...",
  "columnId": "...",
  "title": "Viết API",
  "descriptionText": "bản text của mô tả Yjs",
  "position": 0,
  "assigneeId": "...",
  "assignee": { "id": "...", "name": "Bảo", "email": "...", "avatarUrl": null },
  "dueDate": "2026-10-20T00:00:00.000Z",
  "labels": [{ "id": "...", "name": "Backend", "color": "#10b981" }],
  "createdById": "...",
  "version": 3,
  "isOverdue": false,
  "createdAt": "...",
  "updatedAt": "..."
}
```

**Thống kê:** `dueSoon` là thẻ chưa xong có hạn trong 7 ngày tới, `completionRate` là phần trăm thẻ nằm trong cột hoàn thành (làm tròn). Số liệu tính lúc gọi, client gọi lại khi cần, không có sự kiện realtime riêng.

**Sửa thẻ:** luôn gửi `version` đang có. Nếu nhận 409 `VERSION_CONFLICT`, `error.details.current` là bản mới nhất trên server; client giữ bản nháp, cho người dùng xem bản mới rồi gửi lại với version mới.

**Kéo thẻ:** client có thể hiển thị tạm vị trí mới, nhưng phải lấy `columns` server trả về (hoặc sự kiện `task:moved`) làm chuẩn. Nếu lỗi thì hoàn lại vị trí cũ.

**Mô tả công việc** không sửa qua API này mà sửa qua Yjs. `descriptionText` chỉ để hiển thị trên thẻ.

## Checklist trong thẻ

Mỗi thẻ có danh sách mục việc cần làm (tối đa 50 mục), mọi thành viên đều thêm, sửa, tick được. Mục không có `version` riêng nên không bị 409 như sửa thẻ.

| Method | Path                                                        | Body                             | Trả về                             |
| ------ | ----------------------------------------------------------- | -------------------------------- | ---------------------------------- |
| GET    | `/projects/:projectId/tasks/:taskId/checklist`              |                                  | `{ items, total, done }`           |
| POST   | `/projects/:projectId/tasks/:taskId/checklist`              | `{ content }` (tối đa 200 ký tự) | 201 `{ item, items, total, done }` |
| PATCH  | `/projects/:projectId/tasks/:taskId/checklist/:itemId`      | `{ content?, isDone? }`          | `{ item, items, total, done }`     |
| POST   | `/projects/:projectId/tasks/:taskId/checklist/:itemId/move` | `{ toIndex }`                    | `{ items, total, done }`           |
| DELETE | `/projects/:projectId/tasks/:taskId/checklist/:itemId`      |                                  | `{ items, total, done }`           |

Mục có dạng `{ id, taskId, content, isDone, position, createdAt, updatedAt }`, `items` luôn theo thứ tự `position`. Sau mỗi thay đổi server phát `checklist:updated` với `{ taskId, items }` (cả danh sách), client thay hẳn danh sách của thẻ đó. Tick/bỏ tick và thêm mục được ghi vào lịch sử của thẻ (`checklist.added`, `checklist.checked`, `checklist.unchecked`).

## Nhãn

| Method | Path                                   | Body                                                                        |
| ------ | -------------------------------------- | --------------------------------------------------------------------------- |
| GET    | `/projects/:projectId/labels`          |                                                                             |
| POST   | `/projects/:projectId/labels`          | `{ name, color: "#RRGGBB" }`                                                |
| PATCH  | `/projects/:projectId/labels/:labelId` | `{ name?, color? }`                                                         |
| DELETE | `/projects/:projectId/labels/:labelId` | Các thẻ đang gắn nhãn sẽ tăng `version` và được phát lại qua `task:updated` |

## Thông báo

Thông báo của chính người đăng nhập, không gắn với một dự án cụ thể nên đường dẫn không có `:projectId`. Danh sách mới nhất trước, tải theo đợt như các danh sách khác (`?limit=30&cursor=<nextCursor>`).

| Method | Path                                  | Body / Query                          | Trả về                                          |
| ------ | ------------------------------------- | ------------------------------------- | ----------------------------------------------- |
| GET    | `/notifications`                      | `?unread=true`, `?limit=`, `?cursor=` | `{ items, nextCursor, unreadCount }`            |
| GET    | `/notifications/unread-count`         |                                       | `{ count }`                                     |
| PATCH  | `/notifications/:notificationId/read` |                                       | `{ notification }` (gọi lại không đổi `readAt`) |
| POST   | `/notifications/read-all`             |                                       | `{ updated }`                                   |
| DELETE | `/notifications/:notificationId`      |                                       | 204                                             |

Mỗi thông báo có dạng `{ id, type, readAt, createdAt, meta, actor, project: { id, name }, task: { id, title } | null }`. `readAt = null` là chưa đọc. Các loại hiện có:

- `task.assigned`: bạn được giao một thẻ (lúc tạo thẻ hoặc khi đổi người phụ trách sang bạn).
- `comment.created`: có bình luận mới ở thẻ bạn phụ trách hoặc bạn tạo, `meta.preview` là 80 ký tự đầu của bình luận.
- `invitation.accepted`: người bạn mời đã chấp nhận lời mời vào dự án.

Không gửi thông báo cho chính người thực hiện thao tác, và không gửi cho người đã rời dự án. Khi thẻ hoặc dự án bị xóa thì các thông báo liên quan cũng bị xóa. Server đẩy thông báo mới qua sự kiện `notification:created`.

## Bình luận, chat, lịch sử

Các danh sách sắp xếp mới nhất trước, tải theo đợt: `?limit=30&cursor=<nextCursor của lần trước>`. Kết quả có dạng `{ items, nextCursor }`, `nextCursor = null` nghĩa là hết.

| Method | Path                                                     | Body                                 |
| ------ | -------------------------------------------------------- | ------------------------------------ |
| GET    | `/projects/:projectId/tasks/:taskId/comments`            |                                      |
| POST   | `/projects/:projectId/tasks/:taskId/comments`            | `{ content, clientId? }`             |
| PATCH  | `/projects/:projectId/tasks/:taskId/comments/:commentId` | `{ content }` (chỉ tác giả)          |
| DELETE | `/projects/:projectId/tasks/:taskId/comments/:commentId` | tác giả hoặc chủ dự án               |
| GET    | `/projects/:projectId/messages`                          |                                      |
| POST   | `/projects/:projectId/messages`                          | `{ content, clientId? }`             |
| GET    | `/projects/:projectId/activity`                          | `?taskId=` để lọc theo một công việc |

`clientId` là id do client tự sinh (ví dụ `crypto.randomUUID()`). Gửi lại cùng `clientId` sẽ trả về bản đã lưu (HTTP 200) thay vì tạo bản trùng. Client dùng giá trị này để khớp tin nhắn tạm với tin đã lưu.
