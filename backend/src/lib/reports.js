// Tiện ích báo cáo vi phạm dùng chung cho bài đăng và bình luận (FR-SOC-08) – phụ trách: Đức Huy (dhuyy-06).
// Dùng chung bảng `public.reports` (migration 0008_reports.sql) để Admin xử lý tại một hàng đợi (FR-ADM-04).
import { z } from 'zod';
import { HttpError } from './errors.js';

export const REPORT_REASONS = ['copyright', 'inappropriate', 'spam', 'other'];

export const reportBodySchema = z.object({
  reason: z.enum(REPORT_REASONS, { message: 'Lý do báo cáo không hợp lệ' }),
  detail: z
    .string()
    .trim()
    .max(1000, 'Mô tả tối đa 1000 ký tự')
    .optional()
    .transform((v) => v || null),
}).refine((b) => b.reason !== 'other' || Boolean(b.detail), {
  message: 'Hãy mô tả vi phạm',
  path: ['detail'],
});

/**
 * Tạo một bản ghi báo cáo vi phạm đang chờ xử lý (`pending`).
 * Chặn trùng báo cáo pending của cùng người gọi cho cùng đối tượng (`409`).
 */
export async function createContentReport(
  sb,
  { targetType, targetId, reporterId, reason, detail, duplicateMessage },
) {
  const { data: pending, error: pErr } = await sb
    .from('reports')
    .select('id')
    .eq('target_type', targetType)
    .eq('target_id', targetId)
    .eq('reporter_id', reporterId)
    .eq('status', 'pending')
    .maybeSingle();
  if (pErr) throw pErr;
  if (pending) throw new HttpError(409, duplicateMessage);

  const { data, error } = await sb
    .from('reports')
    .insert({
      target_type: targetType,
      target_id: targetId,
      reporter_id: reporterId,
      reason,
      detail,
      status: 'pending',
    })
    .select('id, reason, status, created_at')
    .single();
  if (error?.code === '23505') throw new HttpError(409, duplicateMessage);
  if (error) throw error;
  return data;
}

/**
 * Trả tập `target_id` mà `viewerId` đang có báo cáo `pending`.
 * An toàn khi mock test cũ hoặc CSDL chưa có bảng `reports`: ghi cảnh báo và trả Set rỗng.
 */
export async function loadPendingReportSet(sb, targetType, targetIds, viewerId) {
  if (!viewerId || !targetIds?.length) return new Set();
  try {
    const query = sb.from('reports');
    if (!query || typeof query.select !== 'function') return new Set();
    const { data, error } = await query
      .select('target_id')
      .eq('target_type', targetType)
      .eq('reporter_id', viewerId)
      .eq('status', 'pending')
      .in('target_id', targetIds);
    if (error) {
      console.warn('Đọc reports thất bại:', error.message ?? error);
      return new Set();
    }
    return new Set((data ?? []).map((r) => r.target_id));
  } catch (err) {
    console.warn('Không đọc được bảng reports:', err?.message ?? err);
    return new Set();
  }
}
