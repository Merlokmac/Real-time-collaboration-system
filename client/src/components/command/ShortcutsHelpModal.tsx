/*
 * Hộp liệt kê phím tắt (mở bằng phím ? ở trang bảng). Dùng Modal sẵn có nên Esc, khóa cuộn nền và trả focus đã được lo.
 * Mỗi dòng ghi rõ phạm vi: phím nào chỉ có ở trang bảng thì nói rõ, để người dùng không bấm thử ở trang khác rồi tưởng hỏng.
 * Cố ý KHÔNG có Space/Enter: hai phím này của kéo thả bằng bàn phím (dnd-kit), không phải phím tắt.
 */
import { Modal } from '../common/Modal';
import styles from './ShortcutsHelpModal.module.css';

interface Shortcut {
  keys: string[];
  /** Hai cách ghi cùng một phím (Ctrl / ⌘) nối bằng "hoặc" */
  alt?: string[];
  description: string;
  scope: 'all' | 'board';
}

const SHORTCUTS: Shortcut[] = [
  { keys: ['Ctrl', 'K'], alt: ['⌘', 'K'], description: 'Mở bảng lệnh: nhảy tới dự án, việc của bạn, lệnh', scope: 'all' },
  { keys: ['/'], description: 'Đưa con trỏ vào ô tìm kiếm thẻ', scope: 'board' },
  { keys: ['B'], description: 'Xem dạng Bảng', scope: 'board' },
  { keys: ['L'], description: 'Xem dạng Danh sách', scope: 'board' },
  { keys: ['C'], description: 'Xem dạng Lịch', scope: 'board' },
  { keys: ['?'], description: 'Mở hộp này', scope: 'board' },
  { keys: ['Esc'], description: 'Đóng hộp thoại, bảng lệnh hoặc menu đang mở', scope: 'all' },
];

function Keys({ keys }: { keys: string[] }) {
  return (
    <>
      {keys.map((k, i) => (
        <span key={k}>
          {i > 0 && ' + '}
          <kbd className={styles.kbd}>{k}</kbd>
        </span>
      ))}
    </>
  );
}

export function ShortcutsHelpModal({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Phím tắt" onClose={onClose}>
      <table className={styles.table}>
        <thead className={styles.srOnly}>
          <tr>
            <th scope="col">Phím</th>
            <th scope="col">Tác dụng</th>
            <th scope="col">Phạm vi</th>
          </tr>
        </thead>
        <tbody>
          {SHORTCUTS.map((s) => (
            <tr key={s.keys.join('+')}>
              <th scope="row" className={styles.keys}>
                <Keys keys={s.keys} />
                {s.alt && (
                  <>
                    {' hoặc '}
                    <Keys keys={s.alt} />
                  </>
                )}
              </th>
              <td>{s.description}</td>
              <td className={styles.scope}>{s.scope === 'board' ? 'Chỉ ở trang bảng' : 'Mọi trang'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.note}>Phím một chữ không chạy khi bạn đang gõ trong ô nhập.</p>
    </Modal>
  );
}
