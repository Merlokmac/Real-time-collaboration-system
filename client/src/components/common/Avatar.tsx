/*
 * Ảnh đại diện. Không có ảnh (hoặc ảnh lỗi / URL không an toàn) thì hiện chữ cái đầu trên nền màu.
 * Màu nền chọn theo id người dùng nên cùng một người luôn cùng một màu.
 */
import { useState } from 'react';
import { validateAvatarUrl } from '../../utils/validation';
import styles from './Avatar.module.css';

interface AvatarProps {
  name: string;
  /** Dùng để chọn màu nền cố định; không có thì dùng tên */
  id?: string;
  src?: string | null;
  size?: 'sm' | 'md' | 'lg';
}

const COLOR_COUNT = 6; // khớp --avatar-1 … --avatar-6 trong variables.css

/** "Nguyễn Văn Huân" → "NH"; "Huân" → "H" */
function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = words[0][0];
  const last = words.length > 1 ? words[words.length - 1][0] : '';
  return (first + last).toUpperCase();
}

function colorIndex(seed: string): number {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return (Math.abs(hash) % COLOR_COUNT) + 1;
}

/**
 * Phòng thủ lớp 2 phía client (chống URL không hợp lệ như javascript:, data:, //evil.com/...):
 * chỉ cho phép ảnh upload nội bộ (/api/uploads/avatars/...), URL http(s),
 * hoặc blob URL cùng origin do URL.createObjectURL tạo lúc xem trước upload.
 */
function getSafeAvatarSrc(src: string | null | undefined): string | null {
  if (!src) return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (typeof window !== 'undefined' && trimmed.startsWith(`blob:${window.location.origin}/`)) {
    return trimmed;
  }
  return validateAvatarUrl(trimmed) === undefined ? trimmed : null;
}

export function Avatar({ name, id, src, size = 'md' }: AvatarProps) {
  // Nhớ đường dẫn bị lỗi (thay vì true/false) để khi đổi sang ảnh khác thì thử tải lại
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const safeSrc = getSafeAvatarSrc(src);
  const showImage = safeSrc !== null && safeSrc !== failedSrc;
  const className = `${styles.avatar} ${styles[size]}`;

  if (showImage) {
    return <img className={className} src={safeSrc} alt={name} onError={() => setFailedSrc(safeSrc)} />;
  }

  return (
    <span
      className={className}
      style={{ background: `var(--avatar-${colorIndex(id ?? name)})` }}
      role="img"
      aria-label={name}
    >
      {getInitials(name)}
    </span>
  );
}
