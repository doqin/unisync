// Opt-in: set TEAMUP_TEST_DATABASE_URL to a disposable local Postgres with migrations applied.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const connectionString = process.env.TEAMUP_TEST_DATABASE_URL;

test('Team-up transactions on PostgreSQL', { skip: !connectionString }, async (t) => {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(connectionString).hostname));
  const db = new pg.Pool({ connectionString, statement_timeout: 6000 });
  const [owner, a, b, g] = Array.from({ length: 4 }, () => randomUUID());
  const users = [owner, a, b];
  t.after(async () => {
    try {
      await db.query('delete from groups where id=$1', [g]);
      await db.query('delete from auth.users where id=any($1)', [users]);
    } finally {
      await db.end();
    }
  });
  await db.query("insert into groups(id,name,type) values ($1,'Web','course')", [g]);
  const join = (u) => db.query("insert into group_members(group_id,user_id,status) values ($1,$2,'approved')", [g,u]);
  const leave = (u) => db.query('delete from group_members where group_id=$1 and user_id=$2', [g,u]);
  for (const u of users) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [u, u + '@test.edu.vn']);
    await join(u);
  }

  const scalar = async (sql, args) => (await db.query(sql, args)).rows[0].value;
  const save = (id, action, data = {}) =>
    scalar('select save_teamup($1,$2,$3,$4,$5) as value', [owner,g,id,action,data]);
  const create = async () => (await save(null, 'create', {
    title: 'Study', description: 'React', roles_needed: ['UI'], slots: 1,
    deadline: new Date(Date.now() + 86400000).toISOString(),
  })).id;
  const change = (actor, post, action, request = null) =>
    scalar('select change_teamup_request($1,$2,$3,$4,$5,null) as value', [actor,g,post,request,action]);
  const status = (p) => scalar('select status as value from teamup_posts where id=$1', [p]);
  const apply = async (u,p) => (await change(u,p,'pending')).id;
  const accept = (p,r) => change(owner,p,'accepted',r);
  const conflict = { code: 'PT409' };

  await t.test('cancel, reapply, reject stale review and forbid reapplication after decline', async () => {
    const p = await create();
    const first = await apply(a,p);
    await assert.rejects(apply(a,p), conflict);
    await assert.rejects(change(b,p,'cancelled',first), { code: 'PT403' });
    await change(a,p,'cancelled',first);
    const next = await apply(a,p);
    assert.notEqual(first,next);
    await assert.rejects(accept(p,first), { code: 'PT404' });
    await change(owner,p,'declined',next);
    await assert.rejects(apply(a,p), conflict);
  });

  await t.test('last slot is allocated once; increasing capacity preserves pending applicants', async () => {
    const p = await create();
    const ids = await Promise.all([apply(a,p), apply(b,p)]);
    // Hold both connections at the same lock before starting the competing approvals.
    const gate = await db.connect();
    await gate.query('begin');
    await gate.query('select id from teamup_posts where id=$1 for update', [p]);
    const results = Promise.allSettled(ids.map((id) => accept(p,id)));
    await new Promise((resolve) => setTimeout(resolve, 80));
    await gate.query('commit');
    gate.release();
    const settled = await results;
    assert.equal(settled.filter((r) => r.status === 'fulfilled').length, 1);
    const lost = settled.findIndex((r) => r.reason?.code === 'PT409');
    assert.ok(lost >= 0);
    assert.equal(await status(p), 'filled');
    assert.equal((await save(p,'edit',{ slots: 2 })).status, 'open');
    await accept(p,ids[lost]);
    await assert.rejects(save(p,'edit',{ slots: 1 }), conflict);
    await leave(a);
    assert.equal(await status(p), 'open');
    await join(a);
    await save(p,'close');
    await leave(b);
    assert.equal(await status(p), 'closed');
    await join(b);
  });

  await t.test('close and leave racing against review cannot reopen a closed post or lose a slot', async () => {
    const p = await create();
    const r = await apply(a,p);
    const [closing, decision] = await Promise.allSettled([save(p,'close'),accept(p,r)]);
    assert.equal(closing.status,'fulfilled');
    if (decision.status === 'rejected') assert.equal(decision.reason.code,'PT409');
    assert.equal(await status(p), 'closed');
    const q = await create();
    const s = await apply(a,q);
    const [departure, review] = await Promise.allSettled([leave(a),accept(q,s)]);
    assert.equal(departure.status,'fulfilled');
    if (review.status === 'rejected') assert.equal(review.reason.code,'PT409');
    assert.equal(await status(q), 'open');
    assert.equal(await scalar('select status as value from teamup_requests where id=$1',[s]), 'cancelled');
    await leave(owner);
    assert.equal(await status(q),'closed');
  });
});
