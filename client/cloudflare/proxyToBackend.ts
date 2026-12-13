// Proxy dùng chung cho Cloudflare Pages Functions (/api, /socket.io, /yjs).
//
// Vì sao cần proxy: frontend (pages.dev) và backend (Render) khác tên miền. Nếu trình duyệt gọi thẳng
// backend thì cookie phiên `kanban.sid` thành cookie bên thứ ba và CORS/SameSite sẽ chặn. Cho proxy chạy
// cùng origin với trang thì trình duyệt thấy mọi request là "cùng trang" nên cookie đi kèm bình thường,
// và code frontend vẫn gọi `/api`, nối socket cùng origin như khi chạy bằng Vite/nginx.

export interface ProxyContext {
  request: Request;
  env: { BACKEND_URL?: string };
}

// Lỗi trả về cùng dạng `{ error: { code, message } }` với server, để `src/api/client.ts` hiện được
// câu tiếng Việt thay vì trang lỗi HTML của Cloudflare.
function errorResponse(status: number, code: string, message: string): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function proxyToBackend(context: ProxyContext): Promise<Response> {
  // Thiếu cấu hình thì dừng ngay với thông báo rõ, thay vì để request đi sai chỗ rồi lỗi khó hiểu.
  const backendUrl = context.env.BACKEND_URL?.replace(/\/+$/, '');
  if (!backendUrl || !/^https?:\/\//.test(backendUrl)) {
    return errorResponse(
      500,
      'CONFIG_ERROR',
      'Thiếu hoặc sai BACKEND_URL (phải bắt đầu bằng https://): đặt biến này cho cả Production và Preview của dự án Cloudflare Pages.',
    );
  }

  const incoming = new URL(context.request.url);
  const target = backendUrl + incoming.pathname + incoming.search;

  try {
    // Tạo Request mới từ request gốc (không dựng lại header từ đầu) để giữ nguyên mọi header, đặc biệt
    // `Upgrade`/`Connection` của WebSocket (Socket.IO, Yjs), `Cookie` và `Origin`. Dựng lại sẽ làm mất Upgrade.
    // redirect: 'manual' để trả nguyên phản hồi chuyển hướng cho trình duyệt thay vì proxy tự đi theo.
    return await fetch(new Request(target, context.request), { redirect: 'manual' });
  } catch {
    // Thường gặp khi backend trên Render đang ngủ hoặc khởi động lại: báo để người dùng thử lại sau ít phút.
    return errorResponse(502, 'BACKEND_UNAVAILABLE', 'Máy chủ đang khởi động hoặc tạm thời không kết nối được. Vui lòng thử lại sau ít phút.');
  }
}
