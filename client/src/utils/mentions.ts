/*
 * @nhắc tên trong bình luận: các hàm thuần (không phụ thuộc React) để dò, chèn và tô nổi "@Tên Người".
 *
 * Vì sao chỉ là chữ thuần: server chỉ nhận `content` nên không lưu được "ai được nhắc". Client tự dò tên khi hiển thị
 * (xem docs/backend-issues.md mục 21). Hệ quả: đổi tên thành viên thì bình luận cũ không còn được tô nổi.
 *
 * Quy ước so khớp tên khi hiển thị (`splitMentions`): PHÂN BIỆT DẤU nhưng KHÔNG phân biệt hoa/thường
 * ("@huân" khớp "Huân", "@huan" không khớp). Khác với gợi ý lúc gõ (lọc không dấu, để gõ "hu" ra "Huân").
 */

/** Chữ sau @ dài tối đa bao nhiêu ký tự thì thôi coi là đang gõ tên (tên người hiếm khi dài hơn). */
const MENTION_QUERY_MAX = 30;

const WHITESPACE = /\s/;
/** Ký tự được phép đứng ngay sau tên: khoảng trắng hoặc dấu câu (không phải chữ/số). */
const AFTER_NAME = /^[\s\p{P}]/u;

export interface MentionQuery {
  /** Vị trí của dấu @ trong văn bản */
  start: number;
  /** Chữ từ sau @ tới con trỏ */
  query: string;
}

/**
 * Con trỏ có đang nằm trong một "@từ-khóa" đang gõ không. `@` phải ở đầu chuỗi hoặc ngay sau khoảng trắng/xuống dòng
 * (để "a@huan.com" không bật gợi ý). Query cho phép khoảng trắng bên trong (tên nhiều chữ) nhưng không xuống dòng
 * và tối đa MENTION_QUERY_MAX ký tự. Việc đóng danh sách khi không còn tên nào khớp do nơi gọi quyết định.
 */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const end = Math.min(caret, text.length);
  const lowest = Math.max(0, end - MENTION_QUERY_MAX - 1);
  for (let i = end - 1; i >= lowest; i--) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') return null;
    if (ch === '@') {
      if (i > 0 && !WHITESPACE.test(text[i - 1])) return null;
      const query = text.slice(i + 1, end);
      return query.length <= MENTION_QUERY_MAX ? { start: i, query } : null;
    }
  }
  return null;
}

/** Thay đoạn "@query" (từ `start` tới `caret`) bằng "@Tên " và trả văn bản mới cùng vị trí con trỏ (sau khoảng trắng). */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  name: string,
): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(caret);
  const inserted = `@${name} `;
  return { text: before + inserted + after, caret: before.length + inserted.length };
}

export interface MentionSegment {
  type: 'text' | 'mention';
  value: string;
}

/**
 * Tách nội dung thành các đoạn chữ thường / đoạn nhắc tên. Chỉ tô khi "@" đứng đầu chuỗi hoặc sau khoảng trắng, rồi tới
 * ĐÚNG tên một thành viên (xem quy ước ở đầu file) và sau tên là hết chuỗi, khoảng trắng hoặc dấu câu.
 * Tên dài được thử trước nên "@Huân Nguyễn" được tô trọn thay vì chỉ "@Huân".
 */
export function splitMentions(content: string, memberNames: readonly string[]): MentionSegment[] {
  const names = [...new Set(memberNames.map((n) => n.trim()).filter((n) => n !== ''))]
    .map((name) => ({ name, lower: name.toLowerCase() }))
    .sort((a, b) => b.name.length - a.name.length);

  const segments: MentionSegment[] = [];
  let textStart = 0;
  const pushText = (to: number) => {
    if (to > textStart) segments.push({ type: 'text', value: content.slice(textStart, to) });
  };

  let i = 0;
  while (i < content.length) {
    if (content[i] === '@' && (i === 0 || WHITESPACE.test(content[i - 1]))) {
      const hit = names.find(({ name, lower }) => {
        const end = i + 1 + name.length;
        if (content.slice(i + 1, end).toLowerCase() !== lower) return false;
        return end === content.length || AFTER_NAME.test(content[end]);
      });
      if (hit) {
        pushText(i);
        const end = i + 1 + hit.name.length;
        segments.push({ type: 'mention', value: content.slice(i, end) });
        textStart = end;
        i = end;
        continue;
      }
    }
    i++;
  }
  pushText(content.length);
  return segments;
}
