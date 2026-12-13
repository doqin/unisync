import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { createTeamupsRouter } from '../src/routes/teamups.js';
import { errorHandler } from '../src/middleware/error.js';

const user = randomUUID(), group = randomUUID(), id = randomUUID(), other = randomUUID();
const valid = {
  group_id: group, title: 'Tìm đồng đội', description: 'Đồ án React', roles_needed: ['Frontend'],
  slots: 2, deadline: new Date(Date.now() + 86400000).toISOString(),
};

async function fixture(t, { role = 'student', member = 'approved', type = 'course', author = user, rpc, request } = {}) {
  const calls = [];
  const tables = {
    groups: { id: group, type }, group_members: member && { status: member },
    teamup_posts: { id, group_id: group, author_id: author, title: valid.title },
    profiles: [{ id: user, full_name: 'Ngọc' }], teamup_requests: request ?? null,
  };
  const sb = {
    from(table) {
      const data = tables[table];
      return {
        select() { return this; }, eq() { return this; }, in: () => ({ data }),
        maybeSingle: () => ({ data }),
      };
    },
    rpc(name, args) {
      calls.push({ name, args });
      if (rpc) return rpc(name, args);
      if (name === 'list_teamups') return { data: Array(13).fill(tables.teamup_posts) };
      return { data: { id, ...args.p_data } };
    },
  };
  const app = express();
  app.use(express.json(), (req, res, next) => {
    req.user = { id: user };
    req.profile = { id: user, role };
    next();
  }, createTeamupsRouter({ db: () => sb, notify: async () => {} }), errorHandler);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => server.close());
  async function send(method, path, body) {
    return fetch('http://127.0.0.1:' + server.address().port + '/' + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  }
  return { calls, send };
}

test('filters, page and viewer reach the query; 13th item indicates another page', async (t) => {
  const { send, calls } = await fixture(t);
  const data = await (await send('GET', '?q=do%20an&page=2&status=open&group_id=' + group)).json();
  assert.deepEqual(calls[0].args, { p_actor: user, p_id: null, p_group: group, p_q: 'do an', p_status: 'open', p_page: 2 });
  assert.equal(data.items.length, 12);
  assert.equal(data.items[0].author.full_name, 'Ngọc');
  assert.equal(data.has_more, true);
  assert.equal(data.page, 2);
  assert.equal((await send('GET', '?page=-1')).status, 400);
});

test('owner can create, read, edit, close and delete', async (t) => {
  const { send, calls } = await fixture(t);
  assert.equal((await send('POST', '', valid)).status, 201);
  assert.equal((await send('GET', id)).status, 200);
  assert.equal((await send('PATCH', id, { slots: 3 })).status, 200);
  assert.equal((await send('PATCH', id + '/close')).status, 200);
  assert.equal((await send('DELETE', id)).status, 204);
  assert.deepEqual(calls.map((c) => c.args.p_action), ['create', undefined, 'edit', 'close', 'delete']);
});

test('reject invalid payloads and actor/status overrides before writes', async (t) => {
  const { send, calls } = await fixture(t);
  for (const values of [{ slots: 0 }, { slots: 2.5 }, { deadline: null }, { deadline: new Date(0).toISOString() },
    { title: ' ' }, { roles_needed: [] }, { author_id: other }, { status: 'open' }]) {
    assert.equal((await send('POST', '', { ...valid, ...values })).status, 400);
  }
  assert.equal((await send('PATCH', id, { group_id: group })).status, 400);
  assert.equal(calls.length, 0);
});

test('course membership, admin read access and ownership are independent', async (t) => {
  for (const opts of [{ member: null }, { member: 'pending' }, { type: 'major' }, { member: null, role: 'admin' }]) {
    const { send } = await fixture(t, opts);
    assert.equal((await send('POST', '', valid)).status, 403);
    if (!opts.type) assert.equal((await send('GET', id)).status, opts.role ? 200 : 403);
  }
  const { send } = await fixture(t, { author: other, role: 'admin' });
  assert.equal((await send('DELETE', id)).status, 403);
  assert.equal((await send('PATCH', id + '/close')).status, 403);
});

test('SQL conflicts surface as 409', async (t) => {
  const { send } = await fixture(t, { rpc: () => ({ error: { code: 'PT409', message: 'Đã đủ' } }) });
  assert.equal((await send('PATCH', id, { slots: 1 })).status, 409);
});

test('requests: only the owner reviews, members apply, self-apply and forged requests fail', async (t) => {
  const owner = await fixture(t);
  const applicant = await fixture(t, { author: other });
  const path = id + '/requests';
  const item = path + '/' + randomUUID();
  assert.equal((await owner.send('POST', path, {})).status, 403);
  assert.equal((await applicant.send('POST', path, { message: 'x'.repeat(501) })).status, 400);
  assert.equal((await applicant.send('POST', path, { message: ' Xin vào ' })).status, 201);
  assert.equal(applicant.calls[0].args.p_message, 'Xin vào');
  assert.equal((await applicant.send('GET', path)).status, 403);
  assert.equal((await applicant.send('PATCH', item, { status: 'accepted' })).status, 403);
  assert.equal((await applicant.send('PATCH', item, { status: 'cancelled' })).status, 200);
  assert.equal((await owner.send('PATCH', item, { status: 'declined' })).status, 200);
  assert.equal((await owner.send('PATCH', item, { status: 'pending' })).status, 400);
});
