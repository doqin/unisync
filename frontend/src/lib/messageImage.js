// Nén và tải ảnh đính kèm tin nhắn trực tiếp phía trình duyệt (FR-SOC-09, NFR-06).
// Tách riêng khỏi lib/messages.js để các helper định dạng có thể test thuần bằng Node.js.
import { api } from './api.js';
import { compressPostImage } from './postImage.js';
import { supabase } from './supabase.js';

/**
 * Nén ảnh xuống ≤ 1 MB, xin signed upload URL cho hội thoại và tải thẳng lên bucket riêng tư `images`.
 * @param {string} conversationId
 * @param {File} file
 * @param {(stage: 'compress' | 'url' | 'upload') => void} [onStage]
 * @returns {Promise<string>} đường dẫn trong bucket để gửi vào `POST /api/messages/conversations/:id/messages`
 */
export async function uploadMessageImage(conversationId, file, onStage) {
  onStage?.('compress');
  const blob = await compressPostImage(file);

  onStage?.('url');
  const up = await api(`/messages/conversations/${conversationId}/upload-url`, {
    method: 'POST',
    body: { mime_type: blob.type, file_size: blob.size },
  });

  onStage?.('upload');
  const { error } = await supabase.storage
    .from('images')
    .uploadToSignedUrl(up.path, up.token, new Blob([blob], { type: up.content_type }));
  if (error) throw new Error('Tải ảnh lên thất bại, hãy thử lại');

  return up.path;
}
