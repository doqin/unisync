import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { notFound } from '../lib/errors.js';
import { assertGroupAccess } from '../lib/posts.js';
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

export function createTeamupsRouter({ db = supabaseAdmin } = {}) {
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
    res.json(items[0]);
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
  return r;
}

export default createTeamupsRouter();
