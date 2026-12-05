// Một thẻ trong danh sách Dự án của tôi. Cả thẻ là một link vào bảng của dự án.
// Nút ghim KHÔNG nằm trong <Link> (HTML không cho nút lồng trong link): nó là anh em của Link, đặt chồng lên góc phải
// bằng CSS. Nhờ vậy bấm nút ghim không mở dự án, và bàn phím Tab dừng được ở nút riêng.
import { Link } from 'react-router-dom';
import type { ProjectSummary } from '../../types';
import { formatDateTime, formatRelativeTime } from '../../utils/format';
import styles from './ProjectCard.module.css';

interface ProjectCardProps {
  project: ProjectSummary;
  pinned: boolean;
  onTogglePin: (projectId: string) => void;
}

export function ProjectCard({ project, pinned, onTogglePin }: ProjectCardProps) {
  const isOwner = project.role === 'OWNER';

  return (
    <div className={styles.wrapper}>
      <Link to={`/projects/${project.id}`} className={styles.card}>
        <div className={styles.top}>
          <h2 className={styles.name}>{project.name}</h2>
          <span className={`${styles.role} ${isOwner ? styles.owner : ''}`}>
            {isOwner ? 'Chủ dự án' : 'Thành viên'}
          </span>
        </div>

        {project.description ? (
          <p className={styles.description}>{project.description}</p>
        ) : (
          <p className={`${styles.description} ${styles.empty}`}>Chưa có mô tả</p>
        )}

        <div className={styles.meta}>
          <span>{project.memberCount} thành viên</span>
          <span aria-hidden="true">·</span>
          <time dateTime={project.updatedAt} title={formatDateTime(project.updatedAt)}>
            Cập nhật {formatRelativeTime(project.updatedAt)}
          </time>
        </div>
      </Link>
      <button
        type="button"
        className={`${styles.pin} ${pinned ? styles.pinned : ''}`}
        onClick={() => onTogglePin(project.id)}
        data-pin-for={project.id}
        aria-pressed={pinned}
        aria-label={`Ghim dự án ${project.name}`}
        title={pinned ? 'Bỏ ghim (ghim chỉ lưu trên trình duyệt này)' : 'Ghim lên đầu (chỉ lưu trên trình duyệt này)'}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
        </svg>
      </button>
    </div>
  );
}
