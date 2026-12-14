import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../../lib/prisma';
import { forbidden, HttpError, notFound } from '../../lib/errors';
import { env } from '../../config/env';
import { publicUser } from '../../lib/selects';
import { realtime } from '../../realtime/bridge';
import { ServerEvents } from '../../realtime/events';
import { recordActivity } from '../activity/activity.service';
import type { Ctx } from '../../middlewares/auth';

export const PROJECT_FILE_MAX_BYTES = 10 * 1024 * 1024;

const filesRoot = path.resolve(env.FILES_DIR);

const fileSelect = {
  id: true,
  projectId: true,
  uploaderId: true,
  filename: true,
  mimeType: true,
  size: true,
  createdAt: true,
  uploader: { select: publicUser },
} as const;

type AllowedType = 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx';

const types: Record<AllowedType, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// Kiểm tra nội dung file thay vì tin MIME type phía client
function validateFile(file: Express.Multer.File) {
  const filename = path.posix
    .basename(file.originalname.replace(/\\/g, '/'))
    .replace(/\p{Cc}/gu, '')
    .trim();

  const extension = filename.split('.').pop()?.toLowerCase() as AllowedType | undefined;

  if (!filename || filename.length > 255 || !extension || !(extension in types)) {
    throw new HttpError(400, 'INVALID_FILE_TYPE', 'Chỉ hỗ trợ PDF, Word và Excel');
  }

  const data = file.buffer;

  const ole =
    data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));

  const zip = data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

  const matches =
    extension === 'pdf'
      ? data.subarray(0, 5).toString('ascii') === '%PDF-'
      : extension === 'doc' || extension === 'xls'
        ? ole
        : zip && data.includes(Buffer.from(extension === 'docx' ? 'word/document.xml' : 'xl/workbook.xml'));

  if (!matches) {
    throw new HttpError(400, 'INVALID_FILE_TYPE', 'Nội dung file không đúng định dạng PDF, Word hoặc Excel');
  }

  return { filename, extension, mimeType: types[extension] };
}

// Danh sách tài liệu trong dự án
export async function listFiles(projectId: string) {
  return prisma.projectFile.findMany({
    where: { projectId },
    select: fileSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
}

// Tải tài liệu lên
export async function uploadFile(ctx: Ctx, projectId: string, uploaded: Express.Multer.File) {
  const info = validateFile(uploaded);
  const storageKey = `${randomUUID()}.${info.extension}`;

  await fs.mkdir(filesRoot, { recursive: true });

  const absolutePath = path.join(filesRoot, storageKey);
  await fs.writeFile(absolutePath, uploaded.buffer, { flag: 'wx' });

  let item;

  try {
    item = await prisma.projectFile.create({
      data: {
        projectId,
        uploaderId: ctx.userId,
        filename: info.filename,
        storageKey,
        mimeType: info.mimeType,
        size: uploaded.size,
      },
      select: fileSelect,
    });
  } catch (error) {
    await fs.rm(absolutePath, { force: true });
    throw error;
  }

  realtime.toProject(projectId, ServerEvents.fileCreated, item, ctx.socketId);

  await recordActivity({
    projectId,
    actorId: ctx.userId,
    action: 'file.uploaded',
    entityType: 'file',
    entityId: item.id,
    meta: { filename: item.filename, size: item.size },
  });

  return item;
}

// Tìm tài liệu trước khi trả file về client
export async function downloadFile(projectId: string, fileId: string) {
  const file = await prisma.projectFile.findFirst({
    where: { id: fileId, projectId },
  });

  if (!file) throw notFound('Không tìm thấy tài liệu');

  // storageKey do server tạo, không dùng filename của người tải để dựng đường dẫn
  const absolutePath = path.join(filesRoot, file.storageKey);

  try {
    await fs.access(absolutePath);
  } catch {
    throw notFound('Tài liệu không còn trên máy chủ');
  }

  return { path: absolutePath, filename: file.filename, mimeType: file.mimeType };
}

// Chỉ chủ dự án hoặc người tải lên được xóa
export async function deleteFile(ctx: Ctx, projectId: string, fileId: string, isOwner: boolean) {
  const file = await prisma.projectFile.findFirst({
    where: { id: fileId, projectId },
  });

  if (!file) throw notFound('Không tìm thấy tài liệu');

  if (!isOwner && file.uploaderId !== ctx.userId) {
    throw forbidden('Chỉ người tải lên hoặc chủ dự án được xóa tài liệu');
  }

  const deleted = await prisma.projectFile.deleteMany({
    where: { id: fileId, projectId },
  });

  if (deleted.count === 0) throw notFound('Tài liệu đã bị xóa');

  await fs.rm(path.join(filesRoot, file.storageKey), { force: true });

  realtime.toProject(projectId, ServerEvents.fileDeleted, { projectId, fileId }, ctx.socketId);

  await recordActivity({
    projectId,
    actorId: ctx.userId,
    action: 'file.deleted',
    entityType: 'file',
    entityId: fileId,
    meta: { filename: file.filename },
  });
}

// Dọn file vật lý sau khi xóa dự án
export async function removeProjectFilesFromDisk(keys: string[]) {
  const results = await Promise.allSettled(keys.map((key) => fs.rm(path.join(filesRoot, key), { force: true })));

  for (const result of results) {
    if (result.status === 'rejected') {
      console.error('Không xóa được file của dự án', result.reason);
    }
  }
}
