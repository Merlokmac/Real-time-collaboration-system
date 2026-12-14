# Real-time collaboration system

Hệ thống quản lý nhiều dự án bằng bảng Kanban, cộng tác thời gian thực: nhiều người cùng thao tác trên một bảng và thấy thay đổi của nhau ngay lập tức, chat theo dự án, bình luận, thông báo và lịch sử hoạt động.

Đồ án môn **IT4409 – Công nghệ Web và dịch vụ trực tuyến**.

**Bản demo:** https://kanban-it4409.pages.dev

> Backend chạy trên gói miễn phí của Render nên tự ngủ sau 15 phút không có ai dùng. Lần mở đầu tiên có thể chờ khoảng 1 phút; mở trước https://kanban-it4409.pages.dev/api/health để đánh thức. Bản demo có database riêng, không có tài khoản mẫu: hãy tự đăng ký.

## Tính năng

- **Tài khoản:** đăng ký, đăng nhập bằng cookie phiên, hồ sơ, ảnh đại diện, đổi mật khẩu, quản lý phiên đăng nhập.
- **Dự án:** tạo dự án (có mẫu Scrum, Sự kiện, Học tập), ghim, tìm kiếm, cài đặt, thống kê; mời thành viên, phân quyền chủ dự án / thành viên, chuyển quyền.
- **Bảng Kanban:** thêm, đổi tên, sắp xếp cột; tạo thẻ, kéo thả thẻ và cột (chuột, cảm ứng, bàn phím); thu gọn cột; xem dạng Bảng, Danh sách, Lịch; thao tác hàng loạt.
- **Thẻ công việc:** người làm, hạn, nhãn, checklist, bình luận có @nhắc tên; phát hiện sửa trùng (xung đột phiên bản) và cho chọn giữ bản nào.
- **Tìm và lọc:** lọc theo chữ, người làm, nhãn, quá hạn (lưu trên URL); trang "Việc của tôi"; bảng lệnh Ctrl+K.
- **Realtime (Socket.IO):** thay đổi trên bảng, bình luận, checklist, thành viên, chat dự án, thông báo, lịch sử hoạt động cập nhật ngay cho mọi người đang mở; tự tải lại khi mất kết nối rồi nối lại.
- **Yjs:** máy chủ đồng bộ tài liệu cộng tác cho mô tả công việc (`/yjs`); trình soạn trên giao diện đang được tích hợp.
- Giao diện tiếng Việt, responsive cho điện thoại, có chế độ tối.

## Kiến trúc

```
Trình duyệt ──► Frontend React (Vite build ra file tĩnh)
                  │   /api        REST (Express)
                  │   /socket.io  sự kiện realtime
                  │   /yjs        đồng bộ tài liệu Yjs
                  ▼
                Backend Node.js (Express + Socket.IO + y-websocket) ──► PostgreSQL (Prisma)
```

Frontend luôn gọi backend **cùng tên miền** (`/api`, `/socket.io`, `/yjs`), nên cookie phiên `kanban.sid` hoạt động như cookie cùng trang:

| Môi trường | Ai chuyển tiếp sang backend |
|---|---|
| Chạy trên máy | Proxy của Vite (`client/vite.config.ts`) |
| Docker | nginx trong image client (`client/nginx.conf`) |
| Bản demo | Cloudflare Pages Functions (`client/functions/`) → Render |

## Công nghệ

| Phần | Công nghệ |
|---|---|
| Frontend | React 19, TypeScript, Vite, React Router, dnd-kit, socket.io-client, Yjs + y-websocket, CSS Modules |
| Backend | Node.js 20+, Express 5, TypeScript, Prisma, PostgreSQL 16, Socket.IO, y-websocket, express-session, zod, Jest |
| Hạ tầng | Docker, nginx, Cloudflare Pages, Render |

## Cấu trúc thư mục

```
.
├── docker-compose.yml   PostgreSQL cho môi trường dev (cổng 5433)
├── server/              backend
│   ├── prisma/          schema, migrations, dữ liệu mẫu
│   ├── src/             mã nguồn (modules/, realtime/, collab/, lib/)
│   ├── tests/           test API (Jest)
│   ├── docs/            API.md, REALTIME.md
│   └── Dockerfile
└── client/              frontend
    ├── src/             mã nguồn (api/, components/, hooks/, pages/, realtime/, utils/)
    ├── functions/       proxy Cloudflare Pages Functions (chỉ dùng khi deploy)
    ├── cloudflare/      hàm proxy dùng chung cho functions/
    ├── docs/            hướng dẫn chạy, deploy, ghi chú backend
    ├── Dockerfile
    └── nginx.conf
```

## Chạy trên máy

Cần: Node.js 20+ (khuyên dùng 22), Docker Desktop đang mở.

```bash
# 1. Database (ở thư mục gốc repo)
docker compose up -d db

# 2. Backend
cd server
cp .env.example .env            # Windows PowerShell: Copy-Item .env.example .env
                                # rồi đổi SESSION_SECRET (xem server/README.md mục 2.3)
npm install
npx prisma migrate dev
npm run db:seed                 # 3 tài khoản mẫu
npm run dev                     # http://localhost:4000/api/health

# 3. Frontend (terminal khác)
cd client
npm install
npm run dev                     # http://localhost:5173
```

Tài khoản mẫu (mật khẩu `matkhau123`): `bao@demo.vn`, `huan@demo.vn`, `toan@demo.vn`. Muốn thử realtime: mở thêm một cửa sổ ẩn danh, đăng nhập tài khoản khác và mở cùng một dự án.

Chi tiết và lỗi thường gặp: [`server/README.md`](server/README.md), [`client/docs/huong-dan-chay.md`](client/docs/huong-dan-chay.md).

## Deploy

Bản demo dùng Cloudflare Pages (frontend) + Render (backend, Postgres), đều miễn phí và không cần thẻ. Các bước đầy đủ: [`client/docs/deploy-cloudflare-render.md`](client/docs/deploy-cloudflare-render.md).

Cập nhật bản demo:

- **Frontend:** trong `client/`, chạy `npm run build` rồi `npx wrangler pages deploy dist --project-name kanban-it4409 --branch main` (phải có `--branch main`, nếu không sẽ ra bản Preview).
- **Backend:** trên trang Render của dịch vụ, bấm **Manual Deploy** sau khi `main` có code mới.

## Tài liệu

- [`server/docs/API.md`](server/docs/API.md): toàn bộ endpoint, dạng dữ liệu, mã lỗi.
- [`server/docs/REALTIME.md`](server/docs/REALTIME.md): tên sự kiện Socket.IO và cách dùng Yjs.
- [`client/docs/backend-issues.md`](client/docs/backend-issues.md): các điểm frontend đề xuất cho backend.

## Nhóm

| Thành viên | Phụ trách |
|---|---|
| Huân | Frontend: giao diện, bảng Kanban, tích hợp API và sự kiện realtime của bảng, deploy |
| Bảo | Backend: API, database, xác thực, phân quyền |
| Toàn | Realtime: Socket.IO, chat, Yjs |
