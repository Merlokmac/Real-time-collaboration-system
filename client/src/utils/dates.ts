/*
 * Quy ước ngày của app (mọi nơi so sánh ngày PHẢI đi qua hai hàm dưới đây):
 *
 *   - "Ngày của hạn" = 10 ký tự đầu của dueDate (YYYY-MM-DD). Server lưu 00:00 UTC của ngày người dùng đã chọn,
 *     nên 10 ký tự đầu chính là ngày lịch người dùng chọn, không phụ thuộc múi giờ của máy.
 *   - "Hôm nay" = ngày theo GIỜ MÁY. Không dùng toISOString() vì đó là ngày UTC: ở Việt Nam (UTC+7) từ 00:00 đến
 *     07:00 sáng ngày UTC vẫn là hôm qua, thẻ hạn hôm nay sẽ bị xếp nhầm.
 */

/** Ngày của hạn dạng YYYY-MM-DD, hoặc null nếu thẻ không có hạn. */
export function dueDateKey(task: { dueDate: string | null }): string | null {
  return task.dueDate ? task.dueDate.slice(0, 10) : null;
}

/** Hôm nay theo giờ máy, dạng YYYY-MM-DD. Tham số `now` chỉ để dễ thử. */
export function todayKey(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * Hiển thị ngày của hạn dạng dd/mm/yyyy, nhận cả "2026-12-31" lẫn "2026-12-31T00:00:00.000Z".
 * Cắt chuỗi thay vì dùng Intl/Date: Date đổi theo múi giờ máy, nên ở UTC−5 hạn 31/12 (00:00 UTC) sẽ bị hiện thành 30/12.
 */
export function formatDueDay(dayOrIso: string): string {
  const [year, month, day] = dayOrIso.slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}
