/*
 * Theo dõi trạng thái "đang có lớp phủ" để phím tắt toàn cục (useHotkey) biết khi nào phải im lặng.
 *
 *   - Lớp phủ = Modal, menu thả xuống (DropdownMenu), bảng lệnh... Mỗi lớp phủ gọi registerOverlay() khi mở và
 *     gọi hàm hủy được trả về khi đóng.
 *   - Kéo thả: Board báo setBoardDragging(true/false) để phím tắt không chen vào lúc đang kéo thẻ.
 * Đây chỉ là biến module (không cần React state) vì chỉ được đọc lúc có phím bấm, không cần vẽ lại giao diện.
 */

let openOverlayCount = 0;
let boardDragging = false;

/** Đăng ký một lớp phủ đang mở. Trả về hàm hủy đăng ký (gọi khi đóng). */
export function registerOverlay(): () => void {
  openOverlayCount += 1;
  let released = false;
  return () => {
    // Chống gọi hai lần (StrictMode chạy cleanup rồi effect lại)
    if (released) return;
    released = true;
    openOverlayCount -= 1;
  };
}

export function isOverlayOpen(): boolean {
  return openOverlayCount > 0;
}

export function setBoardDragging(value: boolean): void {
  boardDragging = value;
}

export function isBoardDragging(): boolean {
  return boardDragging;
}
