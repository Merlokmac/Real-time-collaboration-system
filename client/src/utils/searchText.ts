/*
 * Lọc văn bản ở client, KHÔNG phân biệt dấu tiếng Việt, dùng cho bảng lệnh Ctrl+K.
 *
 * Vì sao tự chuẩn hóa: người dùng gõ "do an" phải tìm ra "Đồ án". normalize('NFD') tách chữ có dấu thành chữ gốc + dấu kết hợp
 * (U+0300–U+036F) để bỏ dấu đi; riêng "đ/Đ" không có dạng tách nên phải đổi tay sang "d".
 * Quy tắc khớp: mọi từ trong truy vấn phải xuất hiện (khớp chuỗi con, không cần đúng thứ tự). Hàm thuần, không phụ thuộc React.
 */

/** Bỏ dấu, đổi đ/Đ thành d, về chữ thường, gộp khoảng trắng thừa. */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Tách truy vấn đã chuẩn hóa thành các từ; truy vấn rỗng cho mảng rỗng (khớp mọi thứ). */
export function queryTerms(query: string): string[] {
  const normalized = normalizeSearch(query);
  return normalized === '' ? [] : normalized.split(' ');
}

/** `text` có chứa mọi từ của truy vấn không (cả hai đều được chuẩn hóa trước khi so). */
export function matchesQuery(text: string, query: string): boolean {
  const terms = queryTerms(query);
  if (terms.length === 0) return true;
  const normalizedText = normalizeSearch(text);
  return terms.every((term) => normalizedText.includes(term));
}

/** Giữ lại các phần tử mà `getText(item)` khớp truy vấn, giữ nguyên thứ tự. */
export function filterByQuery<T>(items: readonly T[], getText: (item: T) => string, query: string): T[] {
  const terms = queryTerms(query);
  if (terms.length === 0) return [...items];
  return items.filter((item) => {
    const text = normalizeSearch(getText(item));
    return terms.every((term) => text.includes(term));
  });
}
