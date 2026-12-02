// Thư viện tài liệu (FR-DOC-*) – phụ trách: Đức Trọng (ImDT06).
//
// Luồng tải lên 4 bước (SRS 3.5, 6.1). Tệp KHÔNG đi qua Express (giới hạn body 4,5 MB của Vercel):
//   1. Client gửi metadata:   POST /api/documents/upload-url
//        { group_id, title, description?, file_name, mime_type?, file_size }
//   2. Express kiểm tra thành viên đã duyệt của nhóm học phần, phần mở rộng/MIME, kích thước ≤ 10 MB
//      → 201 { path, token, signed_url, content_type }
//   3. Client tải thẳng lên Storage, bọc tệp lại với MIME chuẩn do bước 2 trả về:
//        const body = new Blob([file], { type: content_type });
//        supabase.storage.from('documents').uploadToSignedUrl(path, token, body)
//      (Với Blob/File, supabase-js BỎ QUA option `contentType` và dùng `file.type`; trình duyệt có thể để
//      `file.type` rỗng với DOCX/PPTX → bucket từ chối "application/octet-stream is not supported".)
//   4. Client xác nhận:         POST /api/documents
//        { path, group_id, title, description? }
//      Express kiểm tra tệp thật (kích thước, MIME, magic bytes), sai thì xóa tệp; đúng thì ghi `documents`
//      → 201 <bản ghi documents>
//
// Express không lưu gì giữa bước 2 và 4: đường dẫn có dạng `<user_id>/<uuid>.<loại>` nên bước 4 tự
// kiểm tra được tệp là của người đang gọi.
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import {
  DOCUMENT_TYPES, DOCUMENTS_BUCKET, HEAD_BYTES, buildStoragePath, checkDeclaredFile, checkStoredFile, parseStoragePath,
} from '../lib/files.js';
import { loadSignedAuthors, signAvatars } from '../lib/posts.js';
import { validate } from '../middleware/validate.js';
import { uploadLimiter } from '../middleware/rateLimit.js';
import { stub } from './_stub.js';

const meta = {
  group_id: z.uuid('Nhóm học phần không hợp lệ'),
  title: z.string().trim().min(1, 'Nhập tiêu đề').max(200, 'Tiêu đề tối đa 200 ký tự'),
  description: z.string().trim().max(2000, 'Mô tả tối đa 2000 ký tự').optional()
    .transform((v) => v || null),
};

const uploadUrlSchema = z.object({
  ...meta,
  file_name: z.string().trim().min(1).max(255),
  mime_type: z.string().max(255).optional(),
  file_size: z.number().int(),
});

const browseSchema = z.object({
  group_id: z.uuid('Môn học không hợp lệ').optional(),
  file_type: z.enum(Object.keys(DOCUMENT_TYPES), { message: 'Loại tệp không hợp lệ' }).optional(),
  q: z.string().trim().max(200, 'Từ khóa tối đa 200 ký tự').optional(),
  sort: z.enum(['newest', 'rating'], { message: 'Cách sắp xếp không hợp lệ' }).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

const idParam = z.object({ id: z.uuid('Tài liệu không hợp lệ') });

const mineSchema = z.object({ page: z.coerce.number().int().min(1).max(1000).default(1) });

const editSchema = z.object({
  title: z.string().trim().min(1, 'Nhập tiêu đề').max(200, 'Tiêu đề tối đa 200 ký tự').optional(),
  // `.nullish()` (không phải `.optional()`): client gửi `description: null` khi người dùng xóa hết mô tả.
  description: z.string().trim().max(2000, 'Mô tả tối đa 2000 ký tự').nullish()
    .transform((v) => (v === undefined ? undefined : v || null)),
}).refine((b) => Object.keys(b).length > 0, { message: 'Không có thông tin nào để sửa' });

const voteParams = z.object({
  id: z.uuid('Tài liệu không hợp lệ'),
  userId: z.uuid('Đánh giá không hợp lệ'),
});
// true: hữu ích, false: không hữu ích, null: bỏ phiếu.
const voteSchema = z.object({ helpful: z.boolean().nullable() });

const ratingSchema = z.object({
  stars: z.number().int().min(1, 'Số sao từ 1 đến 5').max(5, 'Số sao từ 1 đến 5'),
  // Không gửi = giữ nhận xét cũ; null hoặc chuỗi rỗng = xóa nhận xét.
  comment: z.string().trim().max(500, 'Nhận xét tối đa 500 ký tự').nullish()
    .transform((v) => (v === undefined ? undefined : v || null)),
});

const commentSchema = z.object({
  content: z.string().trim().min(1, 'Nhập nội dung bình luận').max(1000, 'Bình luận tối đa 1000 ký tự'),
});

const newCommentSchema = commentSchema.extend({
  parent_id: z.uuid('Bình luận không hợp lệ').optional(), // có giá trị: trả lời một bình luận
});

// Phân trang thảo luận theo bình luận gốc: `offset` = số bình luận gốc đã tải.
const commentPageSchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(5),
  offset: z.coerce.number().int().min(0).max(1000).default(0),
  // mine: chỉ những cuộc trò chuyện mà người đang xem có viết bình luận hoặc phản hồi.
  sort: z.enum(['newest', 'oldest', 'replies', 'mine'], { message: 'Bộ lọc không hợp lệ' }).default('newest'),
});

const commentParams = z.object({
  id: z.uuid('Tài liệu không hợp lệ'),
  commentId: z.uuid('Bình luận không hợp lệ'),
});

const MAX_COMMENTS = 1000; // đọc tối đa ngần này bình luận mới nhất của một tài liệu
const MAX_REVIEWS = 20;
const MAX_ALL_RATINGS = 500;

// Lý do báo cáo vi phạm (FR-DOC-10); khớp ràng buộc `reports.reason` ở migration 0008.
export const REPORT_REASONS = ['copyright', 'inappropriate', 'spam', 'other'];

const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS, { message: 'Lý do báo cáo không hợp lệ' }),
  detail: z.string().trim().max(1000, 'Mô tả tối đa 1000 ký tự').optional()
    .transform((v) => v || null),
}).refine((b) => b.reason !== 'other' || b.detail, { message: 'Hãy mô tả vi phạm', path: ['detail'] });

const DOWNLOAD_TTL = 60; // giây
const PREVIEW_TYPES = ['pdf', 'png', 'jpg', 'webp']; // loại tệp xem trước được (FR-DOC-09 mở rộng cho ảnh)

/** Lấy tài liệu theo id, 404 nếu không có. */
async function loadDocument(sb, id) {
  const { data, error } = await sb.from('documents').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  if (!data) throw notFound('Không tìm thấy tài liệu');
  return data;
}

/** Điểm trung bình (làm tròn 1 chữ số) và số lượt đánh giá. */
function summarizeRatings(ratings) {
  const count = ratings.length;
  const sum = ratings.reduce((a, x) => a + x.stars, 0);
  return { rating_avg: count ? Math.round((sum / count) * 10) / 10 : null, rating_count: count };
}

/** Gắn điểm đánh giá cho một trang danh sách (FR-DOC-08). Lỗi thì trả danh sách không kèm điểm. */
async function withRatings(sb, docs) {
  if (!docs.length) return docs;
  const { data, error } = await sb.from('document_ratings').select('document_id, stars')
    .in('document_id', docs.map((d) => d.id));
  if (error) {
    console.error('Đọc document_ratings thất bại:', error.message);
    return docs;
  }
  return docs.map((d) => ({ ...d, ...summarizeRatings(data.filter((x) => x.document_id === d.id)) }));
}

/** Thẻ người đăng: tên, ngành, ảnh đại diện đã ký, số tài liệu đã tải lên. */
async function loadUploader(sb, userId) {
  const { data: profile, error } = await sb.from('profiles').select('id, full_name, avatar_url, major')
    .eq('id', userId).maybeSingle();
  if (error) throw error;
  if (!profile) return null;
  const [[signed], { count, error: cErr }] = await Promise.all([
    signAvatars(sb, [profile]),
    sb.from('documents').select('id', { count: 'exact', head: true }).eq('uploader_id', userId),
  ]);
  if (cErr) console.error('Đếm tài liệu của người đăng thất bại:', cErr.message);
  return { ...signed, document_count: cErr ? null : count };
}

/** Nhận xét kèm đánh giá, gắn tên và ảnh người viết. */
async function loadReviews(sb, ratings, me) {
  // Đánh giá của chính mình luôn có mặt (kể cả chỉ chấm sao) và đứng đầu; người khác chỉ hiện khi có nhận xét.
  const at = (x) => x.updated_at ?? x.created_at ?? '';
  const mine = ratings.filter((x) => x.user_id === me);
  const others = ratings.filter((x) => x.user_id !== me && x.comment).sort((a, b) => at(b).localeCompare(at(a)));
  const shown = [...mine, ...others].slice(0, MAX_REVIEWS);
  if (!shown.length) return [];
  const authors = await loadSignedAuthors(sb, shown.map((x) => x.user_id));
  return shown.map((x) => ({
    user_id: x.user_id, stars: x.stars, comment: x.comment ?? null,
    created_at: x.created_at ?? null, updated_at: x.updated_at ?? null,
    author: authors.get(x.user_id) ?? null,
  }));
}

/** Số lượt đánh giá theo từng mức sao: { 1: n, ..., 5: n }. */
const ratingDistribution = (ratings) => {
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const x of ratings) dist[x.stars] += 1;
  return dist;
};

/** Gắn số người thấy hữu ích và phiếu của người đang xem vào từng đánh giá. Lỗi (chưa có bảng) thì bỏ qua. */
async function withVotes(sb, documentId, me, reviews) {
  if (!reviews.length) return reviews;
  const { data, error } = await sb.from('document_rating_votes').select('rater_id, voter_id, helpful')
    .eq('document_id', documentId);
  if (error) {
    console.error('Đọc document_rating_votes thất bại:', error.message);
    return reviews.map((r) => ({ ...r, helpful_count: 0, my_vote: null }));
  }
  return reviews.map((r) => {
    const votes = data.filter((v) => v.rater_id === r.user_id);
    return {
      ...r,
      helpful_count: votes.filter((v) => v.helpful).length,
      my_vote: votes.find((v) => v.voter_id === me)?.helpful ?? null,
    };
  });
}

/** CSDL chưa có cột mới (chưa chạy migration): Postgres 42703 hoặc PostgREST PGRST204. */
const missingColumn = (error) => ['42703', 'PGRST204'].includes(error?.code);

/** CSDL chưa có bảng mới (chưa chạy migration): Postgres 42P01 hoặc PostgREST PGRST205. */
const missingTable = (error) => ['42P01', 'PGRST205'].includes(error?.code);

/** Tên tệp khi người dùng tải về: tiêu đề + phần mở rộng thật. */
const downloadName = (doc) => `${doc.title.replace(/[\/:*?"<>|]/g, '_').slice(0, 150)}.${doc.file_type}`;

const confirmSchema = z.object({
  ...meta,
  path: z.string().max(255),
});

/** Đọc vài byte đầu của tệp trên Storage qua signed URL ngắn hạn (không tải cả tệp vào bộ nhớ). */
async function readHeadFromStorage(sb, path) {
  const { data, error } = await sb.storage.from(DOCUMENTS_BUCKET).createSignedUrl(path, 60);
  if (error) throw error;
  const res = await fetch(data.signedUrl, { headers: { Range: `bytes=0-${HEAD_BYTES - 1}` } });
  if (!res.ok) throw new Error(`Không đọc được tệp (${res.status})`);
  const reader = res.body.getReader();
  const chunks = [];
  let len = 0;
  while (len < HEAD_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    len += value.length;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks).subarray(0, HEAD_BYTES);
}

/** Nhóm phải là nhóm học phần và người dùng là thành viên đã duyệt (FR-DOC-01). */
async function assertCourseMember(sb, groupId, userId) {
  const { data: group, error } = await sb.from('groups').select('id, type').eq('id', groupId).maybeSingle();
  if (error) throw error;
  if (!group) throw notFound('Không tìm thấy nhóm');
  if (group.type !== 'course') throw badRequest('Tài liệu chỉ đăng trong nhóm học phần');

  const { data: member, error: mErr } = await sb.from('group_members').select('status')
    .eq('group_id', groupId).eq('user_id', userId).maybeSingle();
  if (mErr) throw mErr;
  if (member?.status !== 'approved') throw forbidden('Bạn chưa là thành viên đã duyệt của nhóm này');
}

/**
 * @param {object} [deps] thay thế khi test (Supabase giả).
 * @param {() => any} [deps.db] trả về client Supabase service_role.
 * @param {(sb: any, path: string) => Promise<Uint8Array>} [deps.readHead]
 */
export function createDocumentsRouter({ db = supabaseAdmin, readHead = readHeadFromStorage } = {}) {
  const r = Router();

  // Nhóm học phần mà người dùng có thể đăng tài liệu (thành viên đã duyệt), cho form tải lên.
  r.get('/my-groups', async (req, res, next) => {
    try {
      const sb = db();
      const { data: members, error } = await sb.from('group_members').select('group_id')
        .eq('user_id', req.user.id).eq('status', 'approved');
      if (error) throw error;
      const ids = members.map((m) => m.group_id);
      if (!ids.length) return res.json([]);
      const { data: groups, error: gErr } = await sb.from('groups').select('id, name, code')
        .in('id', ids).eq('type', 'course').order('name');
      if (gErr) throw gErr;
      res.json(groups);
    } catch (e) {
      next(e);
    }
  });

  // Bước 1–2: cấp signed upload URL.
  r.post('/upload-url', uploadLimiter, validate({ body: uploadUrlSchema }), async (req, res, next) => {
    try {
      const { group_id, file_name, mime_type, file_size } = req.body;
      const check = checkDeclaredFile({ fileName: file_name, mimeType: mime_type, size: file_size });
      if (!check.ok) throw badRequest(check.error);

      const sb = db();
      await assertCourseMember(sb, group_id, req.user.id);

      const path = buildStoragePath(req.user.id, check.fileType);
      const { data, error } = await sb.storage.from(DOCUMENTS_BUCKET).createSignedUploadUrl(path);
      if (error) throw error;
      res.status(201).json({ path: data.path, token: data.token, signed_url: data.signedUrl, content_type: check.mime });
    } catch (e) {
      next(e);
    }
  });

  // Bước 4: xác nhận và ghi bản ghi tài liệu.
  r.post('/', validate({ body: confirmSchema }), async (req, res, next) => {
    try {
      const { path, group_id, title, description } = req.body;
      const parsed = parseStoragePath(path);
      if (!parsed) throw badRequest('Đường dẫn tệp không hợp lệ');
      if (parsed.userId !== req.user.id) throw forbidden('Tệp không thuộc về bạn');

      const sb = db();
      // Kiểm tra trùng TRƯỚC mọi thao tác xóa, để không bao giờ xóa tệp của tài liệu đã ghi.
      const { data: existing, error: exErr } = await sb.from('documents').select('id')
        .eq('file_path', path).maybeSingle();
      if (exErr) throw exErr;
      if (existing) throw new HttpError(409, 'Tài liệu này đã được xác nhận');

      const discard = async (err) => {
        await sb.storage.from(DOCUMENTS_BUCKET).remove([path]).catch(() => {});
        throw err;
      };

      try {
        await assertCourseMember(sb, group_id, req.user.id);
      } catch (e) {
        await discard(e);
      }

      const { data: info, error: infoErr } = await sb.storage.from(DOCUMENTS_BUCKET).info(path);
      if (infoErr || !info) throw badRequest('Chưa thấy tệp trên kho lưu trữ, hãy tải lên trước');

      const head = await readHead(sb, path);
      const fileError = checkStoredFile(parsed.fileType, { size: info.size, contentType: info.contentType, head });
      if (fileError) await discard(badRequest(fileError));

      const { data: doc, error: insErr } = await sb.from('documents').insert({
        group_id, uploader_id: req.user.id, title, description,
        file_path: path, file_type: parsed.fileType, file_size: info.size,
      }).select().single();
      if (insErr?.code === '23505') throw new HttpError(409, 'Tài liệu này đã được xác nhận');
      if (insErr) throw insErr;
      res.status(201).json(doc);
    } catch (e) {
      next(e);
    }
  });

  // Danh sách môn học (nhóm học phần) để duyệt theo môn (FR-DOC-03).
  r.get('/subjects', async (_req, res, next) => {
    try {
      const { data, error } = await db().from('groups').select('id, name, code')
        .eq('type', 'course').order('name');
      if (error) throw error;
      res.json(data);
    } catch (e) {
      next(e);
    }
  });

  // Duyệt và tìm kiếm tài liệu (FR-DOC-03, FR-DOC-04): lọc theo môn, loại tệp, từ khóa không dấu.
  r.get('/', validate({ query: browseSchema }), async (req, res, next) => {
    try {
      const { group_id, file_type, q } = req.query; // đã kiểm tra bởi browseSchema
      const page = Number(req.query.page ?? 1);
      const limit = 20;
      const sb = db();
      const { data, error } = await sb.rpc('search_documents', {
        p_q: q ?? null, p_group: group_id ?? null, p_file_type: file_type ?? null,
        p_sort: req.query.sort === 'rating' ? 'rating' : 'newest',
        p_limit: limit, p_offset: (page - 1) * limit,
      });
      if (error) throw error;
      res.json({ items: await withRatings(sb, data), page, has_more: data.length === limit });
    } catch (e) {
      next(e);
    }
  });

  // Tài liệu do chính người dùng tải lên. Truy vấn đơn giản trên bảng documents, không dùng hàm tìm kiếm.
  r.get('/mine', validate({ query: mineSchema }), async (req, res, next) => {
    try {
      const limit = 20;
      const page = Number(req.query.page ?? 1);
      const sb = db();
      const { data, error } = await sb.from('documents').select('*')
        .eq('uploader_id', req.user.id).order('created_at', { ascending: false })
        .range((page - 1) * limit, page * limit - 1);
      if (error) throw error;
      res.json({ items: await withRatings(sb, data), page, has_more: data.length === limit });
    } catch (e) {
      next(e);
    }
  });

  // Chi tiết một tài liệu (FR-DOC-05, FR-DOC-06).
  r.get('/:id', validate({ params: idParam }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      // Hồ sơ người tải lên hiển thị cho mọi sinh viên đã đăng nhập (SRS 2.4.2, RLS profiles_select).
      const uploader = await loadUploader(sb, doc.uploader_id);
      // select('*'): CSDL chưa có cột `comment` (chưa chạy migration 0012) vẫn đọc được đánh giá.
      const { data: ratings, error } = await sb.from('document_ratings').select('*')
        .eq('document_id', doc.id);
      if (error) throw error;
      const { data: favorite, error: favErr } = await sb.from('document_favorites').select('user_id')
        .eq('document_id', doc.id).eq('user_id', req.user.id).maybeSingle();
      if (favErr) console.error('Đọc document_favorites thất bại:', favErr.message);
      const { data: myReport, error: repErr } = await sb.from('reports').select('id')
        .eq('target_type', 'document').eq('target_id', doc.id)
        .eq('reporter_id', req.user.id).eq('status', 'pending').maybeSingle();
      // Báo cáo vi phạm là tính năng phụ (FR-DOC-10): lỗi hoặc CSDL chưa có bảng `reports` thì ghi nhật ký,
      // không được chặn trang chi tiết.
      if (repErr) console.error('Đọc reports thất bại:', repErr.message);
      res.json({
        ...doc,
        uploader_name: uploader?.full_name ?? null,
        uploader,
        ...summarizeRatings(ratings),
        my_rating: ratings.find((x) => x.user_id === req.user.id)?.stars ?? null,
        my_comment: ratings.find((x) => x.user_id === req.user.id)?.comment ?? null,
        reviews: await withVotes(sb, doc.id, req.user.id, await loadReviews(sb, ratings, req.user.id)),
        rating_dist: ratingDistribution(ratings),
        // Lượt của người khác chỉ chấm sao (không nằm trong danh sách nhận xét), để giao diện ghi chú cho khớp số lượt.
        stars_only_count: ratings.filter((x) => x.user_id !== req.user.id && !x.comment).length,
        is_favorite: Boolean(favorite),
        my_report_pending: Boolean(myReport),
      });
    } catch (e) {
      next(e);
    }
  });

  // Tải xuống bằng signed URL có thời hạn ngắn (FR-DOC-05, NFR-06). Bucket không công khai.
  r.get('/:id/download', validate({ params: idParam }), async (req, res, next) => {
    try {
      const doc = await loadDocument(db(), req.params.id);
      const { data, error } = await db().storage.from(DOCUMENTS_BUCKET)
        .createSignedUrl(doc.file_path, DOWNLOAD_TTL, { download: downloadName(doc) });
      if (error) throw error;
      const { error: incErr } = await db().rpc('increment_download', { p_id: doc.id });
      // Bộ đếm lượt tải chỉ là tính năng phụ (FR-DOC-07): lỗi hoặc chưa có hàm trên CSDL thì ghi nhật ký,
      // không được chặn việc tải xuống (FR-DOC-05).
      if (incErr) console.error('increment_download thất bại:', incErr.message);
      res.json({ url: data.signedUrl, expires_in: DOWNLOAD_TTL });
    } catch (e) {
      next(e);
    }
  });

  // Người tải lên sửa tiêu đề/mô tả (FR-DOC-06).
  r.patch('/:id', validate({ params: idParam, body: editSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      if (doc.uploader_id !== req.user.id) throw forbidden('Chỉ người tải lên mới sửa được tài liệu này');
      const { data, error } = await sb.from('documents').update(req.body).eq('id', doc.id).select().single();
      if (error) throw error;
      res.json(data);
    } catch (e) {
      next(e);
    }
  });

  // Người tải lên xóa tài liệu của mình; Admin xóa tài liệu vi phạm (FR-DOC-06).
  r.delete('/:id', validate({ params: idParam }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const isAdmin = req.profile?.role === 'admin';
      if (doc.uploader_id !== req.user.id && !isAdmin) throw forbidden('Bạn không có quyền xóa tài liệu này');
      const { error } = await sb.from('documents').delete().eq('id', doc.id);
      if (error) throw error;
      // Xóa tệp sau khi đã xóa bản ghi; nếu lỗi thì tệp mồ côi, không ảnh hưởng dữ liệu hiển thị.
      await sb.storage.from(DOCUMENTS_BUCKET).remove([doc.file_path]).catch(() => {});
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // Xem trước PDF và ảnh ngay trên trang (FR-DOC-09): signed URL không ép tải về.
  r.get('/:id/preview', validate({ params: idParam }), async (req, res, next) => {
    try {
      const doc = await loadDocument(db(), req.params.id);
      if (!PREVIEW_TYPES.includes(doc.file_type)) throw badRequest('Chỉ xem trước được tệp PDF hoặc ảnh');
      const { data, error } = await db().storage.from(DOCUMENTS_BUCKET).createSignedUrl(doc.file_path, DOWNLOAD_TTL);
      if (error) throw error;
      res.json({ url: data.signedUrl, expires_in: DOWNLOAD_TTL });
    } catch (e) {
      next(e);
    }
  });

  // Đánh giá 1–5 sao, mỗi người một đánh giá cho một tài liệu (FR-DOC-08).
  r.put('/:id/rating', validate({ params: idParam, body: ratingSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const { stars, comment } = req.body;
      const changes = { stars };
      if (comment !== undefined) changes.comment = comment;
      const { data: existing, error: exErr } = await sb.from('document_ratings').select('user_id')
        .eq('document_id', doc.id).eq('user_id', req.user.id).maybeSingle();
      if (exErr) throw exErr;
      // Sửa đánh giá: ghi lại thời điểm sửa. CSDL chưa có cột updated_at (chưa chạy 0014) thì lưu không kèm thời gian.
      const update = async () => {
        const save = (row) => sb.from('document_ratings').update(row)
          .eq('document_id', doc.id).eq('user_id', req.user.id).select().single();
        const result = await save({ ...changes, updated_at: new Date().toISOString() });
        return missingColumn(result.error) ? save(changes) : result;
      };
      let { error } = existing
        ? await update()
        : await sb.from('document_ratings').insert({ document_id: doc.id, user_id: req.user.id, ...changes }).select().single();
      // Hai lần gửi đầu tiên cùng lúc (bấm đúp, hai tab): lần sau trùng khóa thì chuyển sang cập nhật.
      if (!existing && error?.code === '23505') ({ error } = await update());
      if (error) throw error;
      res.json({ my_rating: stars });
    } catch (e) {
      next(e);
    }
  });

  // Toàn bộ người đã đánh giá (kể cả chỉ chấm sao), mới nhất trước, cho hộp "Xem tất cả đánh giá".
  r.get('/:id/ratings', validate({ params: idParam }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const query = () => sb.from('document_ratings').select('*').eq('document_id', doc.id);
      // Sắp xếp trước khi giới hạn để giữ các đánh giá mới nhất. CSDL chưa có created_at (chưa chạy 0014) thì lấy không sắp xếp.
      let { data, error } = await query().order('created_at', { ascending: false }).limit(MAX_ALL_RATINGS);
      if (missingColumn(error)) ({ data, error } = await query().limit(MAX_ALL_RATINGS));
      if (error) throw error;
      const at = (x) => x.updated_at ?? x.created_at ?? '';
      const sorted = [...data].sort((a, b) => at(b).localeCompare(at(a)));
      const authors = await loadSignedAuthors(sb, sorted.map((x) => x.user_id));
      res.json({
        items: await withVotes(sb, doc.id, req.user.id, sorted.map((x) => ({
          user_id: x.user_id, stars: x.stars, comment: x.comment ?? null,
          created_at: x.created_at ?? null, updated_at: x.updated_at ?? null,
          author: authors.get(x.user_id) ?? null,
        }))),
      });
    } catch (e) {
      next(e);
    }
  });

  // Đánh dấu một đánh giá là hữu ích / không hữu ích; helpful: null để bỏ phiếu. Không tự chấm đánh giá của mình.
  r.put('/:id/ratings/:userId/vote', validate({ params: voteParams, body: voteSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const { id, userId } = req.params;
      if (userId === req.user.id) throw badRequest('Không thể chấm đánh giá của chính bạn');
      const { data: rating, error } = await sb.from('document_ratings').select('user_id')
        .eq('document_id', id).eq('user_id', userId).maybeSingle();
      if (error) throw error;
      if (!rating) throw notFound('Không tìm thấy đánh giá');
      const key = { document_id: id, rater_id: userId, voter_id: req.user.id };
      const { helpful } = req.body;
      const { error: vErr } = helpful === null
        ? await sb.from('document_rating_votes').delete()
          .eq('document_id', id).eq('rater_id', userId).eq('voter_id', req.user.id)
        : await sb.from('document_rating_votes').upsert({ ...key, helpful }, { onConflict: 'document_id,rater_id,voter_id' });
      // CSDL chưa có bảng phiếu (chưa chạy migration 0015): báo rõ thay vì "Lỗi máy chủ".
      if (missingTable(vErr)) throw new HttpError(503, 'Tính năng đánh dấu hữu ích chưa sẵn sàng, vui lòng thử lại sau');
      if (vErr) throw vErr;
      res.json({ my_vote: helpful });
    } catch (e) {
      next(e);
    }
  });

  // Đếm lượt xem: client gọi một lần khi mở trang chi tiết (tách khỏi GET để tải lại dữ liệu không cộng thêm).
  r.post('/:id/view', validate({ params: idParam }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const { error } = await sb.rpc('increment_document_view', { p_id: doc.id });
      if (error) throw error;
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // Yêu thích / bỏ yêu thích (gọi lặp lại không đổi kết quả).
  r.put('/:id/favorite', validate({ params: idParam }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const { error } = await sb.from('document_favorites').upsert(
        { document_id: doc.id, user_id: req.user.id },
        { onConflict: 'document_id,user_id' },
      );
      if (error) throw error;
      res.json({ is_favorite: true });
    } catch (e) {
      next(e);
    }
  });

  r.delete('/:id/favorite', validate({ params: idParam }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const { error } = await sb.from('document_favorites').delete()
        .eq('document_id', doc.id).eq('user_id', req.user.id);
      if (error) throw error;
      res.json({ is_favorite: false });
    } catch (e) {
      next(e);
    }
  });

  // Thảo luận dưới tài liệu: ai xem được tài liệu thì xem và gửi được.
  // Trả một đợt bình luận gốc theo bộ lọc, kèm toàn bộ phản hồi của chúng (cũ → mới).
  r.get('/:id/comments', validate({ params: idParam, query: commentPageSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const limit = Number(req.query.limit ?? 5);
      const offset = Number(req.query.offset ?? 0);
      const sort = req.query.sort ?? 'newest';
      const { data, error, count } = await sb.from('document_comments')
        // select('*'): CSDL chưa có cột `parent_id` (chưa chạy migration 0013) vẫn đọc được bình luận.
        .select('*', { count: 'exact' })
        .eq('document_id', doc.id).order('created_at', { ascending: false }).limit(MAX_COMMENTS);
      if (error) throw error;

      const time = (c) => Date.parse(c.created_at);
      const ids = new Set(data.map((c) => c.id));
      const isRoot = (c) => !c.parent_id || !ids.has(c.parent_id);
      const repliesByRoot = new Map();
      for (const x of data) {
        if (isRoot(x)) continue;
        if (!repliesByRoot.has(x.parent_id)) repliesByRoot.set(x.parent_id, []);
        repliesByRoot.get(x.parent_id).push(x);
      }
      const replyCount = (x) => repliesByRoot.get(x.id)?.length ?? 0;
      const involved = (x) => x.author_id === req.user.id
        || (repliesByRoot.get(x.id) ?? []).some((y) => y.author_id === req.user.id);
      const newestFirst = (x, y) => time(y) - time(x);
      const orders = {
        newest: newestFirst,
        mine: newestFirst,
        oldest: (x, y) => time(x) - time(y),
        replies: (x, y) => replyCount(y) - replyCount(x) || newestFirst(x, y),
      };
      const matched = data.filter((x) => isRoot(x) && (sort !== 'mine' || involved(x))).sort(orders[sort]);
      const roots = matched.slice(offset, offset + limit);
      const rootIds = new Set(roots.map((c) => c.id));
      const replies = data.filter((c) => !isRoot(c) && rootIds.has(c.parent_id)).sort((x, y) => time(x) - time(y));
      const page = [...roots, ...replies];

      const authors = await loadSignedAuthors(sb, page.map((c) => c.author_id));
      res.json({
        items: page.map((c) => ({ ...c, author: authors.get(c.author_id) ?? null })),
        total: count ?? data.length,
        has_more: matched.length > offset + roots.length,
      });
    } catch (e) {
      next(e);
    }
  });

  r.post('/:id/comments', validate({ params: idParam, body: newCommentSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      const row = { document_id: doc.id, author_id: req.user.id, content: req.body.content };
      if (req.body.parent_id) {
        const { data: parent, error: pErr } = await sb.from('document_comments').select('*')
          .eq('id', req.body.parent_id).eq('document_id', doc.id).maybeSingle();
        if (pErr) throw pErr;
        if (!parent) throw notFound('Bình luận bạn trả lời không còn nữa');
        // Chỉ một cấp: trả lời của một trả lời được gắn vào bình luận gốc.
        row.parent_id = parent.parent_id ?? parent.id;
      }
      const { data, error } = await sb.from('document_comments').insert(row).select('*').single();
      // CSDL chưa có cột parent_id (chưa chạy migration 0013): báo rõ thay vì "Lỗi máy chủ".
      if (error && row.parent_id && ['42703', 'PGRST204'].includes(error.code)) {
        throw new HttpError(503, 'Tính năng trả lời chưa sẵn sàng, hệ thống đang cập nhật. Bạn vẫn bình luận bình thường được.');
      }
      if (error) throw error;
      const authors = await loadSignedAuthors(sb, [req.user.id]);
      res.status(201).json({ ...data, author: authors.get(req.user.id) ?? null });
    } catch (e) {
      next(e);
    }
  });

  // Chỉ người viết sửa được bình luận của mình.
  r.patch('/:id/comments/:commentId', validate({ params: commentParams, body: commentSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const { id, commentId } = req.params;
      const { data: comment, error } = await sb.from('document_comments').select('id, author_id')
        .eq('id', commentId).eq('document_id', id).maybeSingle();
      if (error) throw error;
      if (!comment) throw notFound('Không tìm thấy bình luận');
      if (comment.author_id !== req.user.id) throw forbidden('Chỉ người viết mới sửa được bình luận này');
      const { data, error: upErr } = await sb.from('document_comments').update({ content: req.body.content })
        .eq('id', comment.id).select('id, author_id, content, created_at').single();
      if (upErr) throw upErr;
      res.json(data);
    } catch (e) {
      next(e);
    }
  });

  // Người viết xóa bình luận của mình; Admin xóa bình luận vi phạm.
  r.delete('/:id/comments/:commentId', validate({ params: commentParams }), async (req, res, next) => {
    try {
      const sb = db();
      const { id, commentId } = req.params;
      const { data: comment, error } = await sb.from('document_comments').select('id, author_id')
        .eq('id', commentId).eq('document_id', id).maybeSingle();
      if (error) throw error;
      if (!comment) throw notFound('Không tìm thấy bình luận');
      if (comment.author_id !== req.user.id && req.profile?.role !== 'admin') {
        throw forbidden('Bạn không có quyền xóa bình luận này');
      }
      const { error: delErr } = await sb.from('document_comments').delete().eq('id', comment.id);
      if (delErr) throw delErr;
      res.status(204).end();
    } catch (e) {
      next(e);
    }
  });

  // Báo cáo tài liệu vi phạm (FR-DOC-10). Ghi vào bảng `reports` dùng chung; Admin xử lý ở hàng đợi (FR-ADM-04).
  r.post('/:id/report', validate({ params: idParam, body: reportSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const doc = await loadDocument(sb, req.params.id);
      if (doc.uploader_id === req.user.id) throw badRequest('Không thể báo cáo tài liệu của chính bạn');

      const DUP = 'Bạn đã báo cáo tài liệu này, quản trị viên đang xem xét';
      const { data: pending, error: pErr } = await sb.from('reports').select('id')
        .eq('target_type', 'document').eq('target_id', doc.id)
        .eq('reporter_id', req.user.id).eq('status', 'pending').maybeSingle();
      if (pErr) throw pErr;
      if (pending) throw new HttpError(409, DUP);

      const { data, error } = await sb.from('reports').insert({
        target_type: 'document', target_id: doc.id, reporter_id: req.user.id,
        reason: req.body.reason, detail: req.body.detail, status: 'pending',
      }).select('id, reason, status, created_at').single();
      // Hai yêu cầu đồng thời: chỉ mục duy nhất `reports_one_pending` chặn bản thứ hai.
      if (error?.code === '23505') throw new HttpError(409, DUP);
      if (error) throw error;
      res.status(201).json(data);
    } catch (e) {
      next(e);
    }
  });

  // Phần còn lại của module chưa cài đặt.
  r.use(stub('Thư viện tài liệu', 'FR-DOC-03..10', 'Đức Trọng'));
  return r;
}

export default createDocumentsRouter();
