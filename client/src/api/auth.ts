// API tài khoản: /auth/* và /users/me. Mỗi hàm trả về User (đã bỏ lớp { user } bọc ngoài).
import type { User } from '../types';
import { api } from './client';

export interface RegisterInput {
  email: string;
  /** 8–72 ký tự */
  password: string;
  /** 1–60 ký tự */
  name: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface UpdateMeInput {
  name?: string;
  /** null để xóa ảnh đại diện */
  avatarUrl?: string | null;
}

export interface ChangePasswordInput {
  /** 1–72 ký tự */
  currentPassword: string;
  /** 8–72 ký tự, khác currentPassword */
  newPassword: string;
}

export interface RevokedSessionsResult {
  /** Số phiên trên thiết bị/trình duyệt khác đã bị thu hồi (có thể bằng 0) */
  revokedSessions: number;
}

type UserResponse = { user: User };

/** Đăng ký xong server tự đăng nhập luôn (đặt cookie phiên). 409 EMAIL_TAKEN nếu trùng email. */
export async function register(input: RegisterInput): Promise<User> {
  const { user } = await api.post<UserResponse>('/auth/register', input);
  return user;
}

/** 401 INVALID_CREDENTIALS nếu sai email hoặc mật khẩu. */
export async function login(input: LoginInput): Promise<User> {
  const { user } = await api.post<UserResponse>('/auth/login', input);
  return user;
}

export function logout(): Promise<void> {
  return api.post<void>('/auth/logout');
}

/** Lấy người dùng của phiên hiện tại; 401 UNAUTHORIZED nếu chưa đăng nhập. */
export async function me(options?: { signal?: AbortSignal }): Promise<User> {
  const { user } = await api.get<UserResponse>('/auth/me', options);
  return user;
}

export async function updateMe(input: UpdateMeInput): Promise<User> {
  const { user } = await api.patch<UserResponse>('/users/me', input);
  return user;
}

/** Tải ảnh đại diện (PNG/JPG/GIF/WEBP ≤ 2MB, trường bắt buộc là `avatar`). */
export async function uploadAvatar(file: File): Promise<User> {
  const formData = new FormData();
  formData.append('avatar', file);
  const { user } = await api.post<UserResponse>('/users/me/avatar', formData);
  return user;
}

/** Xóa ảnh đại diện hiện tại (server trả 200 `{ user }`, không phải 204). */
export async function deleteAvatar(): Promise<User> {
  const { user } = await api.delete<UserResponse>('/users/me/avatar');
  return user;
}

/** Đổi mật khẩu: giữ phiên hiện tại, thu hồi mọi phiên khác. Có chung rate limit 429 với đăng nhập. */
export function changePassword(input: ChangePasswordInput): Promise<RevokedSessionsResult> {
  return api.patch<RevokedSessionsResult>('/auth/password', input);
}

/** Thu hồi mọi phiên đăng nhập trên trình duyệt/thiết bị khác, giữ nguyên phiên hiện tại. */
export function logoutAll(): Promise<RevokedSessionsResult> {
  return api.post<RevokedSessionsResult>('/auth/logout-all');
}
