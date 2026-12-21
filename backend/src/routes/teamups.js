import { notifyTeamup } from '../lib/teamupEmail.js';
import { notifyTeamupInApp } from '../lib/notifications.js';
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { forbidden, notFound } from '../lib/errors.js';
import { assertGroupAccess, loadSignedAuthors } from '../lib/posts.js';
import { listTeamups, loadTeamup, requireCourseMember, teamupQuery, teamupRpc } from '../lib/teamups.js';

const params = z.object({ id: z.uuid() });
const fields = z.strictObject({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
  roles_needed: z.array(z.string().trim().min(1).max(60)).min(1).max(12)
    .transform((roles) => [...new Set(roles)]),
  slots: z.number().int().min(1).max(32767),
  deadline: z.iso.datetime({ offset: true }).refine((s) => Date.parse(s) > Date.now(), 'Hạn đăng ký đã qua'),
});
const create = fields.extend({ group_id: z.uuid() });
const edit = fields.partial().refine((body) => Object.keys(body).length > 0);
const handle = (fn) => (req, res, next) => fn(req, res).catch(next);

export function createTeamupsRouter({
  db = supabaseAdmin,
  notify = notifyTeamup,
  notifyInApp = notifyTeamupInApp,
} = {}) {
  const r = Router();
  r.get('/', validate({ query: teamupQuery }), handle(async (req, res) => {
    const query = teamupQuery.parse(req.query);
    if (query.group_id) await assertGroupAccess(db(), query.group_id, req.user.id, req.profile);
    res.json(await listTeamups(db(), req.user.id, query));
  }));

  r.get('/:id', validate({ params }), handle(async (req, res) => {
    const post = await loadTeamup(db(), req);
    const { items } = await listTeamups(db(), req.user.id, { id: post.id });
    if (!items.length) throw notFound('Không tìm thấy bài tuyển');
    const { data, error } = await db().from('teamup_requests')
      .select('id, status, message, created_at').eq('teamup_id', post.id).eq('user_id', req.user.id).maybeSingle();
    if (error) throw error;
    res.json({ ...items[0], my_request: data });
  }));

  const save = (action) => handle(async (req, res) => {
    const sb = db();
    let groupId;
    if (action === 'create') {
      groupId = req.body.group_id;
      await requireCourseMember(sb, groupId, req.user.id);
    } else {
      const post = await loadTeamup(sb, req, { owner: true, write: true });
      groupId = post.group_id;
    }
    const data = await teamupRpc(sb, 'save_teamup', {
      p_actor: req.user.id, p_group: groupId, p_id: req.params.id ?? null,
      p_action: action, p_data: ['create', 'edit'].includes(action) ? req.body : {},
    });
    if (action === 'delete') return res.status(204).end();
    res.status(action === 'create' ? 201 : 200).json(data);
  });
  r.post('/', validate({ body: create }), save('create'));
  r.patch('/:id', validate({ params, body: edit }), save('edit'));
  r.patch('/:id/close', validate({ params }), save('close'));
  r.delete('/:id', validate({ params }), save('delete'));
  r.get('/:id/requests', validate({ params }), handle(async (req, res) => {
    const sb = db();
    const post = await loadTeamup(sb, req, { owner: true, write: true });
    const { data, error } = await sb.from('teamup_requests')
      .select('id, user_id, status, message, created_at').eq('teamup_id', post.id)
      .order('created_at', { ascending: false });
    if (error) throw error;
    const people = await loadSignedAuthors(sb, data.map((item) => item.user_id));
    res.json({ items: data.map((item) => ({ ...item, user: people.get(item.user_id) })) });
  }));

  const request = (submitting) => handle(async (req, res) => {
    const sb = db();
    const action = submitting ? 'pending' : req.body.status;
    const reviewing = action === 'accepted' || action === 'declined';
    const post = await loadTeamup(sb, req, { owner: reviewing, write: true });
    if (!reviewing && post.author_id === req.user.id) throw forbidden('Bạn là chủ bài tuyển');
    const result = await teamupRpc(sb, 'change_teamup_request', {
      p_actor: req.user.id, p_group: post.group_id, p_post: post.id,
      p_request: req.params.requestId ?? null, p_action: action, p_message: req.body.message ?? null,
    });
    if (action !== 'cancelled') {
      // Only committed transitions generate notifications. Mail failure never reverses a decision.
      await notifyInApp(sb, { post, request: result, actor: req.profile });
      await notify(sb, { post, request: result, actor: req.profile });
    }
    res.status(submitting ? 201 : 200).json(result);
  });
  r.post('/:id/requests', validate({
    params, body: z.strictObject({ message: z.string().trim().max(500).optional() }),
  }), request(true));
  r.patch('/:id/requests/:requestId', validate({
    params: params.extend({ requestId: z.uuid() }),
    body: z.strictObject({ status: z.enum(['accepted', 'declined', 'cancelled']) }),
  }), request(false));
  return r;
}

export default createTeamupsRouter();
