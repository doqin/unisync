// Nhắn tin trực tiếp 1-1 giữa các Mutual (FR-SOC-09) – phụ trách: Đức Huy (dhuyy-06).
//
// Hợp đồng API:
//   - GET    /api/messages/unread-count                        Số hội thoại có tin chưa đọc
//   - GET    /api/messages/conversations                       Danh sách hội thoại đã có tin nhắn (?q=&limit=30)
//   - POST   /api/messages/conversations                       Tìm hoặc tạo hội thoại 1-1 với `peer_id`
//   - GET    /api/messages/conversations/:id/messages          Tải tin nhắn (?before=&after=&limit=30)
//   - POST   /api/messages/conversations/:id/upload-url        Cấp signed upload URL cho ảnh tin nhắn (≤ 1 MB)
//   - POST   /api/messages/conversations/:id/messages          Gửi tin nhắn (chữ và/hoặc 1 ảnh, idempotent theo client_msg_id)
//   - PATCH  /api/messages/conversations/:id/read              Cập nhật mốc đã đọc của người gọi
//   - DELETE /api/messages/conversations/:id/messages/:msgId   Thu hồi tin nhắn của chính mình (soft-delete + xóa ảnh Storage)
import { Router } from 'express';
import { z } from 'zod';
import { supabaseAdmin } from '../lib/supabase.js';
import { badRequest, forbidden, HttpError, notFound } from '../lib/errors.js';
import { signAvatars } from '../lib/posts.js';
import {
  IMAGES_BUCKET,
  buildMessageImagePath,
  checkDeclaredMessageImage,
  checkStoredMessageImage,
  checkStoredMessageImageMeta,
  parseMessageImagePath,
  readImageHeadFromStorage,
  signMessageImages,
} from '../lib/messageImages.js';
import {
  CONVERSATION_SELECT,
  DEFAULT_MESSAGE_LIMIT,
  MAX_CONVERSATIONS_LIMIT,
  MAX_MESSAGE_LIMIT,
  MESSAGE_REACTIONS,
  MESSAGE_SELECT,
  PARTICIPANT_SELECT,
  PEER_PROFILE_SELECT,
  aggregateMessageReactions,
  buildMessagePreview,
  canonicalPair,
  compareMessageOrder,
  computeUnreadByConversation,
  countUnreadConversations,
  decodeCursor,
  encodeCursor,
  evaluateMessagingAccess,
  formatMessage,
  getMutualSet,
  getPeerId,
  hydrateMessages,
  loadActiveConversations,
  normalizeVi,
} from '../lib/messages.js';
import { validate } from '../middleware/validate.js';
import { messageLimiter, uploadLimiter } from '../middleware/rateLimit.js';

const conversationIdParam = z.object({
  id: z.uuid('Hội thoại không hợp lệ'),
});

const messageParams = z.object({
  id: z.uuid('Hội thoại không hợp lệ'),
  messageId: z.uuid('Tin nhắn không hợp lệ'),
});

const listConversationsQuery = z.object({
  q: z.string().trim().max(100, 'Từ khóa tối đa 100 ký tự').optional().default(''),
  limit: z.coerce.number().int().min(1).max(MAX_CONVERSATIONS_LIMIT).default(30),
});

const createConversationSchema = z.strictObject({
  peer_id: z.uuid('Người dùng không hợp lệ'),
});

const listMessagesQuery = z.object({
  before: z.string().max(120).optional(),
  after: z.string().max(120).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_MESSAGE_LIMIT).default(DEFAULT_MESSAGE_LIMIT),
});

const uploadUrlSchema = z.strictObject({
  mime_type: z.string().max(255),
  file_size: z.number().int(),
});

const sendMessageSchema = z
  .strictObject({
    content: z
      .string()
      .trim()
      .max(2000, 'Tin nhắn tối đa 2000 ký tự')
      .nullish()
      .transform((v) => (v && v.length > 0 ? v : null)),
    image_path: z
      .string()
      .trim()
      .max(255, 'Đường dẫn ảnh không hợp lệ')
      .nullish()
      .transform((v) => (v && v.length > 0 ? v : null)),
    client_msg_id: z.uuid('Mã tin nhắn không hợp lệ').nullish().transform((v) => v ?? null),
    reply_to_message_id: z.uuid('Tin nhắn trả lời không hợp lệ').nullish().transform((v) => v ?? null),
  })
  .refine((b) => Boolean(b.content || b.image_path), {
    message: 'Vui lòng nhập nội dung hoặc chọn ảnh',
    path: ['content'],
  });

const reactionBodySchema = z.strictObject({
  reaction: z.enum(MESSAGE_REACTIONS, { message: 'Cảm xúc không hợp lệ' }),
});

const markReadSchema = z.strictObject({
  last_read_message_id: z.uuid('Tin nhắn không hợp lệ').nullish().transform((v) => v ?? null),
});

function sanitizePeer(profile) {
  if (!profile) return null;
  const { is_locked, ...pub } = profile;
  return { ...pub, is_locked: Boolean(is_locked) };
}

/** Tải hội thoại theo ID và xác nhận người gọi là 1 trong 2 thành viên. */
async function loadMemberConversation(sb, conversationId, userId) {
  const { data: conv, error } = await sb
    .from('conversations')
    .select(CONVERSATION_SELECT)
    .eq('id', conversationId)
    .maybeSingle();
  if (error) throw error;
  if (!conv) throw notFound('Không tìm thấy hội thoại');
  if (conv.user_low_id !== userId && conv.user_high_id !== userId) {
    throw forbidden('Bạn không có quyền truy cập hội thoại này');
  }
  return conv;
}

/** Tải thông tin đối phương + quyền gửi tin + mốc đọc của cả 2 bên cho 1 hội thoại. */
async function buildConversationMeta(sb, conv, viewerId) {
  const peerId = getPeerId(conv, viewerId);
  const [peerRes, mutualSet, partsRes] = await Promise.all([
    sb.from('profiles').select(PEER_PROFILE_SELECT).eq('id', peerId).maybeSingle(),
    getMutualSet(sb, viewerId, [peerId]),
    sb.from('conversation_participants').select(PARTICIPANT_SELECT).eq('conversation_id', conv.id),
  ]);
  if (peerRes.error) throw peerRes.error;
  if (partsRes.error) throw partsRes.error;

  const peerRaw = peerRes.data ?? null;
  const [signedPeer] = peerRaw ? await signAvatars(sb, [sanitizePeer(peerRaw)]) : [null];
  const isMutual = mutualSet.has(peerId);
  const access = evaluateMessagingAccess(peerRaw, isMutual);

  const myPart = (partsRes.data ?? []).find((p) => p.user_id === viewerId) ?? null;
  const peerPart = (partsRes.data ?? []).find((p) => p.user_id === peerId) ?? null;

  return {
    id: conv.id,
    peer: signedPeer,
    is_mutual: isMutual,
    ...access,
    last_message_at: conv.last_message_at ?? null,
    created_at: conv.created_at,
    my_last_read_message_id: myPart?.last_read_message_id ?? null,
    my_last_read_at: myPart?.last_read_at ?? null,
    peer_last_read_message_id: peerPart?.last_read_message_id ?? null,
    peer_last_read_at: peerPart?.last_read_at ?? null,
  };
}

/** Áp dụng bộ lọc cursor theo `(created_at DESC, id DESC)` hoặc `(created_at ASC, id ASC)`. */
function applyMessageCursor(query, rawCursor, direction) {
  if (!rawCursor) return query;
  const cursor = decodeCursor(rawCursor);
  if (!cursor) throw badRequest('Con trỏ phân trang không hợp lệ');
  if (direction === 'before') {
    if (cursor.id) {
      return query.or(
        `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
      );
    }
    return query.lt('created_at', cursor.createdAt);
  }
  if (cursor.id) {
    return query.or(
      `created_at.gt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.gt.${cursor.id})`,
    );
  }
  return query.gt('created_at', cursor.createdAt);
}

/** Kiểm tra ảnh đính kèm đã upload lên bucket `images` đúng vị trí, loại, kích thước và magic bytes. */
async function validateUploadedMessageImage(sb, imagePath, conversationId, userId, readHead) {
  const parsed = parseMessageImagePath(imagePath);
  if (!parsed) throw badRequest('Đường dẫn ảnh tin nhắn không hợp lệ');
  if (parsed.conversationId !== conversationId || parsed.userId !== userId) {
    throw forbidden('Ảnh tin nhắn không thuộc hội thoại hoặc tài khoản của bạn');
  }

  const slash = imagePath.lastIndexOf('/');
  const folder = imagePath.slice(0, slash);
  const name = imagePath.slice(slash + 1);
  const { data: listed, error: listErr } = await sb.storage.from(IMAGES_BUCKET).list(folder, { search: name });
  if (listErr) throw listErr;
  const entry = (listed ?? []).find((f) => f.name === name);
  if (!entry) throw badRequest('Ảnh chưa được tải lên Storage hoặc đã bị xóa');

  const metaError = checkStoredMessageImageMeta(parsed.type, {
    size: entry.metadata?.size,
    contentType: entry.metadata?.mimetype,
  });
  if (metaError) {
    await sb.storage.from(IMAGES_BUCKET).remove([imagePath]).catch(() => {});
    throw badRequest(metaError);
  }

  let head;
  try {
    head = await readHead(sb, imagePath);
  } catch {
    throw badRequest('Không đọc được ảnh đã tải lên');
  }
  const contentError = checkStoredMessageImage(parsed.type, {
    size: entry.metadata?.size,
    contentType: entry.metadata?.mimetype,
    head,
  });
  if (contentError) {
    await sb.storage.from(IMAGES_BUCKET).remove([imagePath]).catch(() => {});
    throw badRequest(contentError);
  }
}

/**
 * @param {object} [deps] thay thế khi test (Supabase giả).
 * @param {() => any} [deps.db]
 * @param {(sb: any, path: string) => Promise<Buffer>} [deps.readHead]
 */
export function createMessagesRouter({ db = supabaseAdmin, readHead = readImageHeadFromStorage } = {}) {
  const r = Router();

  // Số hội thoại có tin chưa đọc (cho huy hiệu trên Navbar).
  r.get('/unread-count', async (req, res, next) => {
    try {
      const unread_count = await countUnreadConversations(db(), req.user.id);
      res.json({ unread_count });
    } catch (e) {
      next(e);
    }
  });

  // Danh sách hội thoại đã có ít nhất 1 tin nhắn, mới nhất lên đầu.
  r.get('/conversations', validate({ query: listConversationsQuery }), async (req, res, next) => {
    try {
      const sb = db();
      const q = String(req.query.q ?? '');
      const limit = Number(req.query.limit ?? 30);
      const conversations = await loadActiveConversations(sb, req.user.id, MAX_CONVERSATIONS_LIMIT);
      if (!conversations.length) {
        return res.json({ items: [], unread_conversations: 0 });
      }

      const convIds = conversations.map((c) => c.id);
      const peerIds = [...new Set(conversations.map((c) => getPeerId(c, req.user.id)))];

      const [profilesRes, mutualSet, partsRes, latestMsgsRes] = await Promise.all([
        sb.from('profiles').select(PEER_PROFILE_SELECT).in('id', peerIds),
        getMutualSet(sb, req.user.id, peerIds),
        sb.from('conversation_participants').select(PARTICIPANT_SELECT).in('conversation_id', convIds),
        sb
          .from('messages')
          .select(MESSAGE_SELECT)
          .in('conversation_id', convIds)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false }),
      ]);
      if (profilesRes.error) throw profilesRes.error;
      if (partsRes.error) throw partsRes.error;
      if (latestMsgsRes.error) throw latestMsgsRes.error;

      const signedPeers = await signAvatars(sb, (profilesRes.data ?? []).map(sanitizePeer));
      const peerMap = new Map(signedPeers.map((p) => [p.id, p]));
      const rawPeerMap = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));

      const myPartMap = new Map();
      const peerPartMap = new Map();
      for (const p of partsRes.data ?? []) {
        if (p.user_id === req.user.id) myPartMap.set(p.conversation_id, p);
        else peerPartMap.set(p.conversation_id, p);
      }

      const lastMsgByConv = new Map();
      for (const m of latestMsgsRes.data ?? []) {
        if (!lastMsgByConv.has(m.conversation_id)) lastMsgByConv.set(m.conversation_id, m);
      }

      const unreadMap = computeUnreadByConversation(latestMsgsRes.data ?? [], req.user.id, myPartMap);
      const totalUnreadConversations = unreadMap.size;
      const keyword = normalizeVi(q);

      const items = conversations
        .map((c) => {
          const peerId = getPeerId(c, req.user.id);
          const peer = peerMap.get(peerId) ?? null;
          const rawPeer = rawPeerMap.get(peerId) ?? null;
          if (keyword && !normalizeVi(peer?.full_name).includes(keyword)) return null;

          const lastMsgRaw = lastMsgByConv.get(c.id) ?? null;
          const lastMsg = lastMsgRaw
            ? {
                ...formatMessage(lastMsgRaw),
                preview: buildMessagePreview(lastMsgRaw),
              }
            : null;
          const isMutual = mutualSet.has(peerId);
          const access = evaluateMessagingAccess(rawPeer, isMutual);
          const myPart = myPartMap.get(c.id) ?? null;
          const peerPart = peerPartMap.get(c.id) ?? null;

          return {
            id: c.id,
            peer,
            is_mutual: isMutual,
            ...access,
            last_message_at: c.last_message_at,
            created_at: c.created_at,
            last_message: lastMsg,
            unread_count: unreadMap.get(c.id) ?? 0,
            my_last_read_message_id: myPart?.last_read_message_id ?? null,
            my_last_read_at: myPart?.last_read_at ?? null,
            peer_last_read_message_id: peerPart?.last_read_message_id ?? null,
            peer_last_read_at: peerPart?.last_read_at ?? null,
          };
        })
        .filter(Boolean)
        .slice(0, limit);

      return res.json({ items, unread_conversations: totalUnreadConversations });
    } catch (e) {
      return next(e);
    }
  });

  // Tìm hoặc tạo hội thoại 1-1 với `peer_id`.
  r.post('/conversations', validate({ body: createConversationSchema }), async (req, res, next) => {
    try {
      const sb = db();
      const { peer_id: peerId } = req.body;
      if (peerId === req.user.id) {
        throw badRequest('Không thể tự nhắn tin cho chính mình');
      }

      const { data: peerProfile, error: peerErr } = await sb
        .from('profiles')
        .select(PEER_PROFILE_SELECT)
        .eq('id', peerId)
        .maybeSingle();
      if (peerErr) throw peerErr;
      if (!peerProfile) throw notFound('Không tìm thấy người dùng');

      const [lowId, highId] = canonicalPair(req.user.id, peerId);
      const { data: existing, error: exErr } = await sb
        .from('conversations')
        .select(CONVERSATION_SELECT)
        .eq('user_low_id', lowId)
        .eq('user_high_id', highId)
        .maybeSingle();
      if (exErr) throw exErr;

      if (existing) {
        const meta = await buildConversationMeta(sb, existing, req.user.id);
        return res.status(200).json(meta);
      }

      const mutualSet = await getMutualSet(sb, req.user.id, [peerId]);
      const access = evaluateMessagingAccess(peerProfile, mutualSet.has(peerId));
      if (!access.can_send) {
        throw forbidden(
          access.block_reason === 'peer_locked'
            ? 'Tài khoản này đã bị khóa, không thể bắt đầu trò chuyện'
            : 'Chỉ có thể nhắn tin trực tiếp với người theo dõi lẫn nhau (Mutual)',
        );
      }

      let conv = null;
      let statusCode = 201;
      const { data: inserted, error: insErr } = await sb
        .from('conversations')
        .insert({ user_low_id: lowId, user_high_id: highId, last_message_at: null })
        .select(CONVERSATION_SELECT)
        .single();
      if (insErr) {
        if (insErr.code === '23505') {
          const { data: raceConv, error: raceErr } = await sb
            .from('conversations')
            .select(CONVERSATION_SELECT)
            .eq('user_low_id', lowId)
            .eq('user_high_id', highId)
            .single();
          if (raceErr) throw raceErr;
          conv = raceConv;
          statusCode = 200;
        } else {
          throw insErr;
        }
      } else {
        conv = inserted;
      }

      // Đảm bảo 2 dòng conversation_participants tồn tại cho Realtime & cursor đọc.
      await sb.from('conversation_participants').upsert(
        [
          { conversation_id: conv.id, user_id: lowId },
          { conversation_id: conv.id, user_id: highId },
        ],
        { onConflict: 'conversation_id,user_id', ignoreDuplicates: true },
      );

      const meta = await buildConversationMeta(sb, conv, req.user.id);
      return res.status(statusCode).json(meta);
    } catch (e) {
      return next(e);
    }
  });

  // Tải tin nhắn trong hội thoại (?before= cursor cũ hơn, hoặc ?after= để resync tin mới hơn).
  r.get(
    '/conversations/:id/messages',
    validate({ params: conversationIdParam, query: listMessagesQuery }),
    async (req, res, next) => {
      try {
        const sb = db();
        const conv = await loadMemberConversation(sb, req.params.id, req.user.id);
        const before = req.query.before;
        const after = req.query.after;
        const limit = Number(req.query.limit ?? DEFAULT_MESSAGE_LIMIT);

        if (before && after) {
          throw badRequest('Chỉ dùng một trong hai tham số before hoặc after');
        }

        // Chạy song song meta (profile đối phương, mutual, mốc đọc) cùng lúc với truy vấn tin nhắn.
        const metaPromise = buildConversationMeta(sb, conv, req.user.id);
        metaPromise.catch(() => {}); // tránh unhandled rejection nếu truy vấn messages ném lỗi trước
        let rows = [];
        let hasMore = false;
        let nextBeforeCursor = null;

        if (after) {
          let query = sb
            .from('messages')
            .select(MESSAGE_SELECT)
            .eq('conversation_id', conv.id);
          query = applyMessageCursor(query, after, 'after');
          const { data, error } = await query
            .order('created_at', { ascending: true })
            .order('id', { ascending: true })
            .limit(MAX_MESSAGE_LIMIT);
          if (error) throw error;
          rows = (data ?? []).sort(compareMessageOrder);
        } else {
          let query = sb
            .from('messages')
            .select(MESSAGE_SELECT)
            .eq('conversation_id', conv.id);
          query = applyMessageCursor(query, before, 'before');
          const { data, error } = await query
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(limit + 1);
          if (error) throw error;

          const rawList = data ?? [];
          hasMore = rawList.length > limit;
          rows = rawList.slice(0, limit).sort(compareMessageOrder);
          if (hasMore && rows.length > 0) {
            nextBeforeCursor = encodeCursor(rows[0]);
          }
        }

        let meta;
        let items;
        if (rows.length === 0) {
          meta = await metaPromise;
          items = [];
        } else {
          const signedImagesPromise = signMessageImages(sb, rows);
          const knownNamesPromise = metaPromise.then((m) => {
            const map = new Map();
            if (req.profile?.full_name) map.set(req.user.id, req.profile.full_name);
            if (m?.peer?.id && m.peer.full_name) map.set(m.peer.id, m.peer.full_name);
            return map;
          });
          [meta, items] = await Promise.all([
            metaPromise,
            hydrateMessages(sb, rows, req.user.id, signedImagesPromise, knownNamesPromise),
          ]);
        }

        return res.json({
          conversation: meta,
          items,
          has_more: hasMore,
          next_before_cursor: nextBeforeCursor,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  // Cấp signed upload URL cho ảnh đính kèm tin nhắn (≤ 1 MB, PNG/JPG/WEBP).
  r.post(
    '/conversations/:id/upload-url',
    uploadLimiter,
    validate({ params: conversationIdParam, body: uploadUrlSchema }),
    async (req, res, next) => {
      try {
        const sb = db();
        const conv = await loadMemberConversation(sb, req.params.id, req.user.id);
        const meta = await buildConversationMeta(sb, conv, req.user.id);
        if (!meta.can_send) {
          throw forbidden(meta.block_message || 'Bạn không thể gửi tin nhắn trong hội thoại này');
        }

        const check = checkDeclaredMessageImage({
          mimeType: req.body.mime_type,
          size: req.body.file_size,
        });
        if (!check.ok) throw badRequest(check.error);

        const path = buildMessageImagePath(conv.id, req.user.id, check.type);
        const { data, error } = await sb.storage.from(IMAGES_BUCKET).createSignedUploadUrl(path);
        if (error) throw error;

        return res.json({
          path,
          token: data.token,
          signed_url: data.signedUrl,
          content_type: check.mime,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  // Gửi tin nhắn mới (chữ và/hoặc 1 ảnh). Idempotent theo (conversation_id, sender_id, client_msg_id).
  r.post(
    '/conversations/:id/messages',
    messageLimiter,
    validate({ params: conversationIdParam, body: sendMessageSchema }),
    async (req, res, next) => {
      try {
        const sb = db();
        const conv = await loadMemberConversation(sb, req.params.id, req.user.id);
        const {
          content,
          image_path: imagePath,
          client_msg_id: clientMsgId,
          reply_to_message_id: replyToMessageId,
        } = req.body;

        // Idempotency: nếu retry cùng client_msg_id thì trả lại tin nhắn đã tồn tại.
        if (clientMsgId) {
          const { data: dupMsg, error: dupErr } = await sb
            .from('messages')
            .select(MESSAGE_SELECT)
            .eq('conversation_id', conv.id)
            .eq('sender_id', req.user.id)
            .eq('client_msg_id', clientMsgId)
            .maybeSingle();
          if (dupErr) throw dupErr;
          if (dupMsg) {
            const signed = await signMessageImages(sb, [dupMsg]);
            const [hydrated] = await hydrateMessages(sb, [dupMsg], req.user.id, signed);
            return res.status(200).json(hydrated);
          }
        }

        // Kiểm tra lại quyền Mutual / khóa tài khoản ở mỗi lần gửi.
        const meta = await buildConversationMeta(sb, conv, req.user.id);
        if (!meta.can_send) {
          throw forbidden(meta.block_message || 'Bạn không thể gửi tin nhắn trong hội thoại này');
        }

        if (replyToMessageId) {
          const { data: origin, error: originErr } = await sb
            .from('messages')
            .select('id, conversation_id')
            .eq('id', replyToMessageId)
            .maybeSingle();
          if (originErr) throw originErr;
          if (!origin || origin.conversation_id !== conv.id) {
            throw badRequest('Tin nhắn trả lời không thuộc hội thoại này');
          }
        }

        if (imagePath) {
          await validateUploadedMessageImage(sb, imagePath, conv.id, req.user.id, readHead);
        }

        const { data: inserted, error: insErr } = await sb
          .from('messages')
          .insert({
            conversation_id: conv.id,
            sender_id: req.user.id,
            client_msg_id: clientMsgId,
            reply_to_message_id: replyToMessageId,
            content,
            image_path: imagePath,
          })
          .select(MESSAGE_SELECT)
          .single();

        let saved = inserted;
        let statusCode = 201;
        if (insErr) {
          if (insErr.code === '23505' && clientMsgId) {
            const { data: existing, error: fetchErr } = await sb
              .from('messages')
              .select(MESSAGE_SELECT)
              .eq('conversation_id', conv.id)
              .eq('sender_id', req.user.id)
              .eq('client_msg_id', clientMsgId)
              .single();
            if (fetchErr) throw fetchErr;
            saved = existing;
            statusCode = 200;
          } else {
            throw insErr;
          }
        }

        if (statusCode === 201) {
          const [convUpd, partUpd] = await Promise.all([
            sb
              .from('conversations')
              .update({ last_message_at: saved.created_at })
              .eq('id', conv.id),
            sb
              .from('conversation_participants')
              .upsert(
                {
                  conversation_id: conv.id,
                  user_id: req.user.id,
                  last_read_message_id: saved.id,
                  last_read_at: saved.created_at,
                  updated_at: saved.created_at,
                },
                { onConflict: 'conversation_id,user_id' },
              ),
          ]);
          if (convUpd.error) throw convUpd.error;
          if (partUpd.error) throw partUpd.error;
        }

        const signed = await signMessageImages(sb, [saved]);
        const [hydrated] = await hydrateMessages(sb, [saved], req.user.id, signed);
        return res.status(statusCode).json(hydrated);
      } catch (e) {
        return next(e);
      }
    },
  );

  // Đánh dấu đã đọc (high-water mark cursor; không bao giờ lùi mốc đã đọc về quá khứ).
  r.patch(
    '/conversations/:id/read',
    validate({ params: conversationIdParam, body: markReadSchema }),
    async (req, res, next) => {
      try {
        const sb = db();
        const conv = await loadMemberConversation(sb, req.params.id, req.user.id);
        const requestedId = req.body.last_read_message_id;

        let targetMsg = null;
        if (requestedId) {
          const { data, error } = await sb
            .from('messages')
            .select('id, conversation_id, created_at')
            .eq('id', requestedId)
            .eq('conversation_id', conv.id)
            .maybeSingle();
          if (error) throw error;
          if (!data) throw notFound('Không tìm thấy tin nhắn trong hội thoại');
          targetMsg = data;
        } else {
          const { data, error } = await sb
            .from('messages')
            .select('id, conversation_id, created_at')
            .eq('conversation_id', conv.id)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .limit(1);
          if (error) throw error;
          targetMsg = data?.[0] ?? null;
        }

        const { data: currentPart, error: curErr } = await sb
          .from('conversation_participants')
          .select(PARTICIPANT_SELECT)
          .eq('conversation_id', conv.id)
          .eq('user_id', req.user.id)
          .maybeSingle();
        if (curErr) throw curErr;

        let lastReadMessageId = currentPart?.last_read_message_id ?? null;
        let lastReadAt = currentPart?.last_read_at ?? null;

        if (targetMsg) {
          const curMs = lastReadAt ? Date.parse(lastReadAt) : null;
          const targetMs = Date.parse(targetMsg.created_at);
          if (curMs === null || targetMs >= curMs) {
            lastReadMessageId = targetMsg.id;
            lastReadAt = targetMsg.created_at;
            const { error: upErr } = await sb
              .from('conversation_participants')
              .upsert(
                {
                  conversation_id: conv.id,
                  user_id: req.user.id,
                  last_read_message_id: lastReadMessageId,
                  last_read_at: lastReadAt,
                  updated_at: new Date().toISOString(),
                },
                { onConflict: 'conversation_id,user_id' },
              );
            if (upErr) throw upErr;
          }
        }

        const unread_conversations = await countUnreadConversations(sb, req.user.id);
        return res.json({
          ok: true,
          last_read_message_id: lastReadMessageId,
          last_read_at: lastReadAt,
          unread_conversations,
        });
      } catch (e) {
        return next(e);
      }
    },
  );

  // Thu hồi tin nhắn của chính mình (soft-delete + xóa ảnh Storage nếu có).
  r.delete(
    '/conversations/:id/messages/:messageId',
    validate({ params: messageParams }),
    async (req, res, next) => {
      try {
        const sb = db();
        const conv = await loadMemberConversation(sb, req.params.id, req.user.id);
        const { data: msg, error: msgErr } = await sb
          .from('messages')
          .select(MESSAGE_SELECT)
          .eq('id', req.params.messageId)
          .eq('conversation_id', conv.id)
          .maybeSingle();
        if (msgErr) throw msgErr;
        if (!msg) throw notFound('Không tìm thấy tin nhắn');
        if (msg.sender_id !== req.user.id) {
          throw forbidden('Bạn chỉ có thể thu hồi tin nhắn của chính mình');
        }

        if (msg.recalled_at) {
          return res.json(formatMessage(msg));
        }

        const oldImagePath = msg.image_path;
        const recalledAt = new Date().toISOString();
        const { data: updated, error: updErr } = await sb
          .from('messages')
          .update({ content: null, image_path: null, recalled_at: recalledAt })
          .eq('id', msg.id)
          .eq('conversation_id', conv.id)
          .eq('sender_id', req.user.id)
          .select(MESSAGE_SELECT)
          .single();
        if (updErr) throw updErr;

        if (oldImagePath) {
          try {
            await sb.storage.from(IMAGES_BUCKET).remove([oldImagePath]);
          } catch (rmErr) {
            console.warn('Không xóa được ảnh tin nhắn khi thu hồi:', rmErr?.message ?? rmErr);
          }
        }

        // Dọn các reaction của tin nhắn đã thu hồi.
        try {
          const rq = sb.from('message_reactions');
          if (rq && typeof rq.delete === 'function') {
            await rq.delete().eq('message_id', msg.id);
          }
        } catch (rxErr) {
          console.warn('Không xóa được reaction khi thu hồi:', rxErr?.message ?? rxErr);
        }

        return res.json(formatMessage(updated));
      } catch (e) {
        return next(e);
      }
    },
  );

  // Thả hoặc đổi cảm xúc cho tin nhắn (6 loại giống bài đăng/bình luận).
  r.put(
    '/conversations/:id/messages/:messageId/reaction',
    validate({ params: messageParams, body: reactionBodySchema }),
    async (req, res, next) => {
      try {
        const sb = db();
        const conv = await loadMemberConversation(sb, req.params.id, req.user.id);
        const { data: msg, error: msgErr } = await sb
          .from('messages')
          .select('id, conversation_id, recalled_at')
          .eq('id', req.params.messageId)
          .eq('conversation_id', conv.id)
          .maybeSingle();
        if (msgErr) throw msgErr;
        if (!msg) throw notFound('Không tìm thấy tin nhắn');
        if (msg.recalled_at) {
          throw badRequest('Không thể thả cảm xúc cho tin nhắn đã thu hồi');
        }

        const { error: upErr } = await sb
          .from('message_reactions')
          .upsert(
            { message_id: msg.id, user_id: req.user.id, reaction: req.body.reaction },
            { onConflict: 'message_id,user_id' },
          );
        if (upErr) throw upErr;

        const { data: rows, error: listErr } = await sb
          .from('message_reactions')
          .select('user_id, reaction')
          .eq('message_id', msg.id);
        if (listErr) throw listErr;

        return res.json({ message_id: msg.id, ...aggregateMessageReactions(rows ?? [], req.user.id) });
      } catch (e) {
        return next(e);
      }
    },
  );

  // Gỡ cảm xúc của mình khỏi tin nhắn.
  r.delete(
    '/conversations/:id/messages/:messageId/reaction',
    validate({ params: messageParams }),
    async (req, res, next) => {
      try {
        const sb = db();
        const conv = await loadMemberConversation(sb, req.params.id, req.user.id);
        const { data: msg, error: msgErr } = await sb
          .from('messages')
          .select('id, conversation_id')
          .eq('id', req.params.messageId)
          .eq('conversation_id', conv.id)
          .maybeSingle();
        if (msgErr) throw msgErr;
        if (!msg) throw notFound('Không tìm thấy tin nhắn');

        const { error: delErr } = await sb
          .from('message_reactions')
          .delete()
          .eq('message_id', msg.id)
          .eq('user_id', req.user.id);
        if (delErr) throw delErr;

        const { data: rows, error: listErr } = await sb
          .from('message_reactions')
          .select('user_id, reaction')
          .eq('message_id', msg.id);
        if (listErr) throw listErr;

        return res.json({ message_id: msg.id, ...aggregateMessageReactions(rows ?? [], req.user.id) });
      } catch (e) {
        return next(e);
      }
    },
  );

  return r;
}

export default createMessagesRouter();
