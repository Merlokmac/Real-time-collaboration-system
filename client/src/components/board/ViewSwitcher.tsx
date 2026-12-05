/*
 * Nhóm nút chọn chế độ xem: Bảng | Danh sách | Lịch. Dùng ô radio thật (ẩn đi, nhãn vẽ thành nút) nên trình đọc
 * màn hình đọc "radio, 2 trên 3" và phím mũi tên đổi lựa chọn như chuẩn của trình duyệt, không cần tự viết.
 * `disabled`: khóa lúc đang chạy thao tác hàng loạt (không được rời view Danh sách giữa chừng).
 */
import type { BoardView } from '../../utils/boardView';
import styles from './ViewSwitcher.module.css';

const VIEW_LABEL: Record<BoardView, string> = { board: 'Bảng', list: 'Danh sách', calendar: 'Lịch' };

interface ViewSwitcherProps {
  /** Các chế độ xem đang có, theo thứ tự hiển thị */
  views: readonly BoardView[];
  view: BoardView;
  onChange: (view: BoardView) => void;
  disabled?: boolean;
}

export function ViewSwitcher({ views, view, onChange, disabled = false }: ViewSwitcherProps) {
  return (
    <fieldset className={styles.group} disabled={disabled}>
      <legend className={styles.srOnly}>Chế độ xem</legend>
      {views.map((id) => (
        <label key={id} className={`${styles.option} ${view === id ? styles.selected : ''}`}>
          <input
            type="radio"
            name="board-view"
            className={styles.radio}
            value={id}
            checked={view === id}
            onChange={() => onChange(id)}
          />
          {VIEW_LABEL[id]}
        </label>
      ))}
    </fieldset>
  );
}
