// Ảnh đính kèm tin nhắn trực tiếp (FR-SOC-09, NFR-06).
// Lưu trong bucket riêng tư `images` (≤ 1 MB, 0003_storage.sql), tiền tố `messages/<conversation_id>/<user_id>/<uuid>.<loại>`.
import { randomUUID } from 'node:crypto';
import { DOCUMENT_TYPES, matchesMagic } from './files.js';
import { IMAGES_BUCKET } from './avatar.js';
import { readImageHeadFromStorage } from './postImages.js';

export { IMAGES_BUCKET, readImageHeadFromStorage };
export const MAX_MESSAGE_IMAGE_SIZE = 1024 * 1024; // 1 MB
export const MESSAGE_IMAGE_TTL = 60 * 60; // giây

export const MESSAGE_IMAGE_TYPES = Object.fromEntries(
  ['png', 'jpg', 'webp'].map((t) => [DOCUMENT_TYPES[t].mime, t]),
);

const normMime = (m) => (m ?? '').split(';')[0].trim().toLowerCase();

const sizeError = (size) => {
  if (!Number.isInteger(size) || size <= 0) return 'Ảnh rỗng hoặc kích thước không hợp lệ';
  if (size > MAX_MESSAGE_IMAGE_SIZE) return 'Ảnh tin nhắn vượt quá 1 MB';
  return null;
};

/** Kiểm tra metadata ảnh client khai báo trước khi cấp signed upload URL. */
export function checkDeclaredMessageImage({ mimeType, size }) {
  const mime = normMime(mimeType);
  const type = MESSAGE_IMAGE_TYPES[mime];
  if (!type) return { ok: false, error: 'Ảnh tin nhắn chỉ nhận PNG, JPG hoặc WEBP' };
  const error = sizeError(size);
  if (error) return { ok: false, error };
  return { ok: true, type, mime };
}

/** Kiểm tra metadata ảnh thật trên Storage trước khi đọc magic bytes. */
export function checkStoredMessageImageMeta(type, { size, contentType }) {
  const error = sizeError(size);
  if (error) return error;
  if (normMime(contentType) !== DOCUMENT_TYPES[type].mime) return 'Loại ảnh đã tải lên không hợp lệ';
  return null;
}

/** Kiểm tra toàn diện ảnh thật trên Storage (kích thước, MIME, magic bytes). */
export function checkStoredMessageImage(type, { size, contentType, head }) {
  const metaError = checkStoredMessageImageMeta(type, { size, contentType });
  if (metaError) return metaError;
  if (!matchesMagic(type, head)) return 'Nội dung ảnh không khớp với loại ảnh';
  return null;
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATH_RE = new RegExp(`^messages/(${UUID})/(${UUID})/${UUID}\\.(png|jpg|webp)$`);

export const buildMessageImagePath = (conversationId, userId, type) =>
  `messages/${conversationId}/${userId}/${randomUUID()}.${type}`;

/** @returns {{ conversationId: string, userId: string, type: string } | null} */
export function parseMessageImagePath(path) {
  const m = PATH_RE.exec(path ?? '');
  return m ? { conversationId: m[1], userId: m[2], type: m[3] } : null;
}

/** Ký signed URL hàng loạt cho ảnh tin nhắn chưa thu hồi. */
export async function signMessageImages(sb, messages) {
  const paths = [
    ...new Set(
      (messages ?? [])
        .filter((m) => !m.recalled_at && m.image_path && parseMessageImagePath(m.image_path))
        .map((m) => m.image_path),
    ),
  ];
  if (!paths.length) return new Map();
  const { data, error } = await sb.storage.from(IMAGES_BUCKET).createSignedUrls(paths, MESSAGE_IMAGE_TTL);
  if (error) throw error;
  return new Map((data ?? []).filter((d) => d.signedUrl && !d.error).map((d) => [d.path, d.signedUrl]));
}
