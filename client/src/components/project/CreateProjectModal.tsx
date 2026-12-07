/*
 * Hộp thoại tạo dự án. Tạo thành công thì gọi onCreated(project) — trang cha chuyển vào /projects/:id.
 * Trong lúc đang gửi không cho đóng (Esc / bấm nền / Hủy) và khóa ô nhập/chọn mẫu, để tránh tưởng đã hủy
 * mà thực ra dự án vẫn được tạo.
 *
 * Mẫu dự án (G11):
 *   - "Trống": chỉ đúng 1 request createProject như trước (không gọi getBoard hay gì thêm).
 *   - Mẫu khác: createProject rồi applyProjectTemplate (chuỗi request tuần tự, không nguyên tử).
 *     Tiến độ hiển thị tính CẢ request createProject (là bước 1) để số trên nút nhất quán với "k/tổng" trong thông báo lỗi.
 *   - Dựng mẫu lỗi giữa chừng: dự án đã được tạo (và không bị xóa) nên VẪN gọi onCreated(project, notice) để người dùng
 *     vào dự án; thông báo được trang cha chuyển sang trang bảng (hộp thoại này sẽ bị đóng khi đổi trang).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { getErrorMessage, getFieldErrors } from '../../api/client';
import { createProject } from '../../api/projects';
import { applyProjectTemplate, TemplateApplyError } from '../../api/projectTemplate';
import type { Project } from '../../types';
import { textColorOn } from '../../utils/color';
import { countTemplateRequests, DEFAULT_TEMPLATE_ID, findTemplate, PROJECT_TEMPLATES } from '../../utils/projectTemplates';
import { compactErrors, LIMITS, validateProjectDescription, validateProjectName } from '../../utils/validation';
import { Button } from '../common/Button';
import { ErrorMessage } from '../common/ErrorMessage';
import { Modal } from '../common/Modal';
import { TextAreaField } from '../common/TextAreaField';
import { TextField } from '../common/TextField';
import styles from './CreateProjectModal.module.css';

interface CreateProjectModalProps {
  onClose: () => void;
  /** `notice` chỉ có khi dự án đã tạo nhưng dựng mẫu chưa xong */
  onCreated: (project: Project, notice?: string) => void;
}

type Field = 'name' | 'description';
type Errors = Partial<Record<Field, string>>;

const FORM_ID = 'create-project-form';

export function CreateProjectModal({ onClose, onCreated }: CreateProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [templateId, setTemplateId] = useState(DEFAULT_TEMPLATE_ID);
  // Tiến độ dựng mẫu (gồm cả createProject); null = chưa tới bước dựng mẫu
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const templateLabelId = useId();
  const previewId = useId();
  const template = findTemplate(templateId);

  // Hủy chuỗi request đang chạy khi hộp thoại bị gỡ (ví dụ người dùng đổi trang); tạo lại controller mỗi lần mount (StrictMode)
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    abortRef.current = new AbortController();
    return () => abortRef.current?.abort();
  }, []);

  const handleClose = () => {
    if (!submitting) onClose();
  };

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;

    const clientErrors = compactErrors({
      name: validateProjectName(name),
      description: validateProjectDescription(description),
    });
    if (Object.keys(clientErrors).length > 0) {
      setErrors(clientErrors);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const desc = description.trim();
      const project = await createProject({ name: name.trim(), ...(desc ? { description: desc } : {}) });
      const templateRequests = countTemplateRequests(template);
      if (templateRequests === 0) {
        onCreated(project);
        return;
      }
      setProgress({ done: 1, total: 1 + templateRequests });
      try {
        await applyProjectTemplate(
          project.id,
          template,
          (done, total) => setProgress({ done: done + 1, total: total + 1 }),
          abortRef.current?.signal,
        );
        onCreated(project);
      } catch (err) {
        // Đã bị gỡ (người dùng rời trang): không kéo họ quay lại dự án
        if (abortRef.current?.signal.aborted) return;
        const detail =
          err instanceof TemplateApplyError
            ? `(${err.done + 1}/${err.total + 1}): lỗi khi ${err.step} - ${getErrorMessage(err.cause)}`
            : `: ${getErrorMessage(err)}`;
        onCreated(project, `Đã tạo dự án nhưng chưa dựng xong mẫu ${detail}`);
      }
    } catch (err) {
      const fieldErrors = getFieldErrors(err);
      setErrors(fieldErrors);
      if (Object.keys(fieldErrors).length === 0) setFormError(getErrorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title="Tạo dự án"
      onClose={handleClose}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            Hủy
          </Button>
          {/* Nút nằm ngoài <form> (ở chân hộp thoại) nên nối vào form bằng thuộc tính form */}
          <Button type="submit" form={FORM_ID} loading={submitting}>
            {progress ? `Đang dựng mẫu… ${progress.done}/${progress.total}` : submitting ? 'Đang tạo…' : 'Tạo dự án'}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className={styles.form} onSubmit={handleSubmit} noValidate>
        {formError && <ErrorMessage>{formError}</ErrorMessage>}
        <TextField
          label="Tên dự án"
          name="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setErrors((prev) => ({ ...prev, name: undefined }));
          }}
          error={errors.name}
          maxLength={LIMITS.projectNameMax}
          placeholder="Ví dụ: Đồ án Công nghệ Web"
          required
        />
        <TextAreaField
          label="Mô tả (không bắt buộc)"
          name="description"
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            setErrors((prev) => ({ ...prev, description: undefined }));
          }}
          error={errors.description}
          hint={`${description.trim().length}/${LIMITS.projectDescriptionMax} ký tự`}
          maxLength={LIMITS.projectDescriptionMax}
        />
        <div className={styles.templates}>
          <span id={templateLabelId} className={styles.templatesLabel}>
            Mẫu dự án
          </span>
          {/* Radio gốc của trình duyệt: mũi tên chuyển lựa chọn, Tab ra khỏi nhóm; chạy khỏi cần code phím riêng */}
          <div role="radiogroup" aria-labelledby={templateLabelId} className={styles.templateList}>
            {PROJECT_TEMPLATES.map((t) => (
              <label key={t.id} className={`${styles.templateOption} ${t.id === templateId ? styles.selected : ''}`}>
                <input
                  type="radio"
                  name="template"
                  value={t.id}
                  checked={t.id === templateId}
                  onChange={() => setTemplateId(t.id)}
                  disabled={submitting}
                  aria-describedby={previewId}
                />
                <span className={styles.templateText}>
                  <span className={styles.templateName}>{t.name}</span>
                  <span className={styles.templateDesc}>{t.description}</span>
                </span>
              </label>
            ))}
          </div>
          {/* Xem trước mẫu đang chọn; aria-live để người đọc màn hình nghe được khi đổi mẫu */}
          <div id={previewId} className={styles.preview} aria-live="polite">
            {template.columns.length === 0 ? (
              <p className={styles.previewNote}>Giữ ba cột mặc định: Cần làm, Đang làm, Hoàn thành. Không có nhãn dựng sẵn.</p>
            ) : (
              <>
                <p className={styles.previewTitle}>Cột (theo thứ tự)</p>
                <ol className={styles.columnList}>
                  {template.columns.map((c) => (
                    <li key={c.name} className={styles.columnItem}>
                      {c.name}
                      {c.isDone && (
                        <span className={styles.doneMark} title="Cột hoàn thành" aria-label="(cột hoàn thành)">
                          {' '}
                          ✓
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
                <p className={styles.previewTitle}>Nhãn</p>
                <ul className={styles.chipList}>
                  {template.labels.map((l) => (
                    <li key={l.name} className={styles.chip} style={{ background: l.color, color: textColorOn(l.color) }}>
                      {l.name}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
