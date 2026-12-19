import { HttpError } from '../lib/errors.js';

export const notFoundHandler = (_req, res) => res.status(404).json({ error: 'Không tìm thấy đường dẫn' });

// Lỗi của body-parser (body quá lớn, JSON hỏng) có `status`/`type` nhưng không phải HttpError:
// trả đúng mã 413/400 thay vì 500 để lỗi đầu vào không bị báo nhầm là lỗi máy chủ (NFR-05).
const BODY_ERRORS = {
  'entity.too.large': [413, 'Dữ liệu gửi lên quá lớn'],
  'entity.parse.failed': [400, 'JSON không hợp lệ'],
};

// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, details: err.details });
  const mapped = BODY_ERRORS[err?.type];
  if (mapped) return res.status(mapped[0]).json({ error: mapped[1] });
  console.error(err);
  res.status(500).json({ error: 'Lỗi máy chủ' });
};
