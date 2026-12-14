# Deploy: Cloudflare Pages (frontend) + Render (backend, Postgres)

Cách deploy miễn phí, không cần thẻ. Tất cả giá trị trong `<...>` là placeholder, không ghi bí mật thật vào repo.

## 1. Kiến trúc

```
Trình duyệt ──https──> https://<tên-dự-án>.pages.dev
                          │  /            -> file tĩnh (client/dist, SPA)
                          │  /api/*       ┐
                          │  /socket.io/* ├─ Pages Functions (client/functions) ──https/wss──> https://<service>.onrender.com
                          │  /yjs/*       ┘                                                      │
                                                                                                  └──> Postgres (Render)
```

## 2. Vì sao cần proxy

- Frontend ở `pages.dev`, backend ở `onrender.com` là hai tên miền khác nhau. Gọi thẳng thì cookie phiên `kanban.sid`
  thành cookie bên thứ ba và bị trình duyệt chặn/CORS cản.
- Pages Functions chuyển tiếp `/api`, `/socket.io`, `/yjs` sang backend nên trình duyệt chỉ thấy một origin:
  cookie đi kèm bình thường, code frontend không phải sửa (vẫn gọi `/api`, socket nối cùng origin).
- Code proxy: `client/cloudflare/proxyToBackend.ts` (dùng chung), ba route mỏng trong `client/functions/{api,socket.io,yjs}/[[path]].ts`.
  Proxy giữ nguyên header (kể cả `Upgrade` cho WebSocket) và không tự đi theo redirect.
- Docker/nginx và `npm run dev` (Vite) không dùng thư mục `functions/`.

## 3. Biến môi trường

| Nơi | Biến | Giá trị |
|---|---|---|
| Render (Web Service) | `NODE_ENV` | `production` |
| Render | `DATABASE_URL` | *Internal Database URL* của Postgres Render |
| Render | `SESSION_SECRET` | chuỗi ngẫu nhiên >= 32 ký tự (tự sinh, không commit) |
| Render | `CLIENT_ORIGIN` | `https://<tên-dự-án>.pages.dev` |
| Render | `COOKIE_SAMESITE` | `lax` |
| Render | `UPLOAD_DIR` | `uploads` |
| Render | `PORT` | **không đặt** (Render tự cấp) |
| Cloudflare Pages | `BACKEND_URL` | `https://<service>.onrender.com` (đặt cho **cả Production và Preview**) |

## 4. CP3 – Render (người có tài khoản Render tự làm)

1. New -> Postgres: Free, region Singapore. Chép *Internal Database URL*.
2. New -> Web Service -> *Public Git repository* `https://github.com/Merlokmac/Real-time-collaboration-system`,
   branch `main`, Root Directory `server`, Runtime Docker, Free, region Singapore, Health Check Path `/api/health`.
3. Thêm các biến môi trường ở bảng trên.
4. Đạt khi log deploy có `migrate deploy` thành công và `Server chạy tại`, và
   `https://<service>.onrender.com/api/health` trả `{"ok":true,"db":"up"}`.

## 5. CP4 – Cloudflare Pages (chạy trong thư mục `client/`)

```powershell
cd client
npx wrangler login
npx wrangler pages project create <tên-dự-án> --production-branch main
```

1. Vào dashboard Cloudflare -> project -> Settings -> Variables: đặt `BACKEND_URL=https://<service>.onrender.com`
   cho **Production và Preview**.
2. Build và deploy (phải đứng trong `client/` để wrangler thấy thư mục `functions/`):

```powershell
npm run build
npx wrangler pages deploy dist --project-name <tên-dự-án> --branch main
```

**Bắt buộc `--branch main`**: nếu thiếu, wrangler lấy tên nhánh git hiện tại (`huan/front-end`) và deploy thành bản Preview,
không phải Production. Output phải in URL production `https://<tên-dự-án>.pages.dev`
(URL dạng `<hash>.<tên>.pages.dev` là bản deploy riêng, bình thường).

Thử local trước khi deploy (server dev chạy ở cổng 4000):

```powershell
cd client
npm run build
npx wrangler pages dev dist --binding BACKEND_URL=http://localhost:4000   # http://localhost:8788
```

## 6. Cách kiểm sau khi deploy (trên URL production)

1. `https://<tên-dự-án>.pages.dev/api/health` -> `{"ok":true,"db":"up"}`.
2. Đăng ký -> đăng nhập -> tải lại trang (kể cả `/projects/<id>`) vẫn còn phiên.
3. DevTools -> Network có request `transport=websocket` trả **101**. Mở hai trình duyệt, hai tài khoản cùng dự án:
   kéo thẻ/chat ở A thì B thấy trong <= 2 giây.
4. Yjs: đăng nhập, trong Console chạy
   `new WebSocket(location.origin.replace('http','ws') + '/yjs/task:<taskId>')` -> sự kiện `open`.
   Phân biệt "chưa đăng nhập" và "proxy hỏng" bằng curl (PowerShell, dùng `curl.exe`):
   ```powershell
   curl.exe -i --http1.1 --max-time 5 -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" https://<tên-dự-án>.pages.dev/yjs/task:<taskId>
   ```
   Không cookie: không phải 101 (thường 401, có thể 502). Thêm `-H "Cookie: kanban.sid=<giá trị trong DevTools, dán nguyên văn dạng s%3A...>"`:
   dòng `HTTP/1.1 101` (curl thoát mã 28 sau 5 giây vì kết nối còn mở: bình thường).
   Giao diện trên `main` chưa có trình soạn Yjs nên chỉ kiểm được đường kết nối.

## 7. Giới hạn của gói free (dặn nhóm trước khi demo)

- Render ngủ sau 15 phút không dùng, dậy mất khoảng 50-60 giây; request đầu có thể chậm hoặc lỗi 52x.
  Mở `/api/health` 1-2 phút trước khi demo.
- Ổ đĩa Render không bền: ảnh đại diện tải lên mất khi ngủ/khởi động lại/deploy lại.
- Postgres free hết hạn sau 30 ngày, 1 GB, không backup.
- Cloudflare Workers free: 100k request/ngày (Socket.IO polling tốn request nếu WebSocket hỏng).
- Rate-limit đăng nhập (10 lần sai/15 phút theo `req.ip`) dùng chung: sau proxy `req.ip` là IP của Cloudflare,
  nên cả lớp có thể nhận 429 nếu gõ sai nhiều lần. Dặn nhóm nhập đúng khi demo.
- Cookie `secure` chỉ kiểm được trên bản deploy thật (HTTPS), không kiểm được ở local HTTP.

## 8. Cập nhật bản mới

- Backend: repo nối kiểu *Public Git repository* nên Render **không tự deploy** khi có push. Sau khi `main` đổi,
  vào service trên Render -> *Manual Deploy* -> Deploy latest commit.
- Frontend: chạy lại `npm run build` rồi `npx wrangler pages deploy dist --project-name <tên-dự-án> --branch main` trong `client/`.
