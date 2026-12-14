
import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { ctxOf } from '../../middlewares/auth';
import { projectIdOf } from '../../middlewares/projectAccess';
import { badRequest, HttpError } from '../../lib/errors';
import { deleteFile, downloadFile, listFiles, PROJECT_FILE_MAX_BYTES, uploadFile } from './files.service';

// /api/projects/:projectId/files (đã qua requireProjectMember)
export const filesRouter = Router({ mergeParams: true });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PROJECT_FILE_MAX_BYTES, files: 1 },
}).single('file');

function parseUpload(req: Request, res: Response): Promise<Express.Multer.File> {
  return new Promise((resolve, reject) => {
    upload(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return reject(new HttpError(413, 'FILE_TOO_LARGE', 'Tài liệu tối đa 10MB'));
        }
        return reject(badRequest('Chỉ gửi một file trong trường "file"'));
      }

      if (err) return reject(err);
      if (!req.file) return reject(badRequest('Chưa chọn tài liệu'));

      resolve(req.file);
    });
  });
}

filesRouter.get('/', async (req, res) => {
  res.json({ items: await listFiles(projectIdOf(req)) });
});

filesRouter.post('/', async (req, res) => {
  const file = await parseUpload(req, res);
  const item = await uploadFile(ctxOf(req), projectIdOf(req), file);
  res.status(201).json({ file: item });
});

filesRouter.get('/:fileId/download', async (req, res, next) => {
  const info = await downloadFile(projectIdOf(req), String(req.params.fileId));

  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  res.download(info.path, info.filename, {
    headers: { 'Content-Type': info.mimeType },
  }, (err) => {
    if (err && !res.headersSent) next(err);
  });
});

filesRouter.delete('/:fileId', async (req, res) => {
  await deleteFile(
    ctxOf(req),
    projectIdOf(req),
    String(req.params.fileId),
    req.membership?.role === 'OWNER',
  );

  res.status(204).end();
});
