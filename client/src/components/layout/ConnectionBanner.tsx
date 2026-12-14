/*
 * Dải cảnh báo dưới Header khi mất kết nối thời gian thực (xem useSocketStatus). Nằm TRONG luồng bố cục (AppLayout là
 * flex column, dải này flex-shrink: 0) nên đẩy nội dung trang xuống chứ không che tiêu đề/thanh công cụ.
 *
 * Hai kiểu thông báo:
 *   - mất kết nối thường: socket tự nối lại và các màn hình tải lại dữ liệu khi nối được → chỉ báo, không có nút;
 *   - socket KHÔNG tự nối lại (phiên hết hạn, bị server ngắt): nói rõ và đưa nút "Tải lại trang", thay vì kẹt mãi ở
 *     "Đang thử kết nối lại…".
 *
 * Vùng role="status" luôn có mặt trong DOM (khi ổn chỉ rỗng, không chiếm chỗ): trình đọc màn hình chỉ thông báo được
 * thay đổi nội dung của vùng đã có sẵn, nếu dựng cả vùng cùng lúc với chữ thì thường không được đọc.
 * Không hiện khi chưa đăng nhập (không có socket để theo dõi).
 */
import { useAuth } from '../../hooks/useAuth';
import { useSocketStatus } from '../../hooks/useSocketStatus';
import { Button } from '../common/Button';
import styles from './ConnectionBanner.module.css';

export function ConnectionBanner() {
  const { user } = useAuth();
  const { offline, fatal } = useSocketStatus();
  const show = user !== null && offline;

  return (
    <div role="status" aria-live="polite">
      {show && (
        <div className={styles.banner}>
          {fatal === 'auth' && (
            <span>Mất kết nối do phiên đăng nhập hết hạn. Hãy tải lại trang hoặc đăng nhập lại.</span>
          )}
          {fatal === 'closed' && <span>Kết nối thời gian thực đã bị ngắt và không tự nối lại. Hãy tải lại trang.</span>}
          {fatal === null && (
            <span>Mất kết nối thời gian thực. Đang thử kết nối lại… Thay đổi của người khác có thể chưa hiện.</span>
          )}
          {fatal !== null && (
            <Button variant="secondary" onClick={() => window.location.reload()}>
              Tải lại trang
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
