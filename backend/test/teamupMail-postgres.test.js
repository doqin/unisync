import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const connectionString = process.env.TEAMUP_TEST_DATABASE_URL;
test('Team-up email reservations on PostgreSQL', { skip: !connectionString }, async (t) => {
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(new URL(connectionString).hostname));
  const db = new pg.Pool({ connectionString, statement_timeout: 6000 });
  const [owner, a, b, group] = Array.from({ length: 4 }, () => randomUUID());
  const users = [owner, a, b];
  const ids = [];
  t.after(async () => {
    try {
      await db.query('delete from teamup_mail_log where request_id=any($1)', [ids]);
      await db.query('delete from groups where id=$1', [group]);
      await db.query('delete from auth.users where id=any($1)', [users]);
    } finally {
      await db.end();
    }
  });

  await db.query("insert into groups(id,name,type) values ($1,'Web','course')", [group]);
  for (const id of users) {
    await db.query('insert into auth.users(id,email) values ($1,$2)', [id, id + '@test.edu.vn']);
    await db.query("insert into group_members(group_id,user_id,status) values ($1,$2,'approved')", [group, id]);
  }
  const post = async () => {
    const { rows } = await db.query(
      "insert into teamup_posts(group_id,author_id,title,slots,deadline) values ($1,$2,'Web',2,now()+interval '1 day') returning id",
      [group, owner]);
    return rows[0].id;
  };
  const change = async (user, p, action = 'pending', request = null) => {
    const { rows } = await db.query('select change_teamup_request($1,$2,$3,$4,$5,null) as result',
      [user, group, p, request, action]);
    const { id } = rows[0].result;
    if (action === 'pending') ids.push(id);
    return id;
  };
  const reserve = async (id, event = 'pending', credits = 100) => {
    const { rows } = await db.query('select reserve_teamup_mail($1,$2,$3,null) ok', [id, event, credits]);
    return rows[0].ok;
  };
  const receipt = async (id) => (await db.query(
    "select outcome, reason from teamup_mail_log where request_id=$1 and event='pending'", [id])).rows[0];

  await t.test('cancel and reapply rotates IDs but does not send a second email for the same post', async () => {
    const p = await post();
    const first = await change(a, p);
    const attempts = await Promise.all([reserve(first), reserve(first)]);
    assert.equal(attempts.filter(Boolean).length, 1);
    await db.query("update teamup_mail_log set outcome='submitted' where request_id=$1", [first]);
    await change(a, p, 'cancelled', first);
    const next = await change(a, p);
    assert.notEqual(first, next);
    assert.equal(await reserve(next), false);
    assert.deepEqual(await receipt(next), { outcome: 'skipped', reason: 'post_limit' });
    assert.equal(await reserve(await change(b, p)), true);
    await change(owner, p, 'accepted', next);
    assert.equal(await reserve(next, 'accepted'), true);
    assert.equal(await reserve(next, 'accepted'), false);
  });

  await t.test('different posts share five reservations per applicant under concurrent load', async () => {
    const applicant = randomUUID();
    users.push(applicant);
    await db.query('insert into auth.users(id,email) values ($1,$2)', [applicant, applicant + '@test.edu.vn']);
    await db.query("insert into group_members(group_id,user_id,status) values ($1,$2,'approved')", [group, applicant]);
    const posts = await Promise.all(Array.from({ length: 8 }, post));
    const requests = await Promise.all(posts.map((p) => change(applicant, p)));
    const results = await Promise.all(requests.map((id) => reserve(id)));
    assert.equal(results.filter(Boolean).length, 5);
    const blocked = results.indexOf(false);
    assert.deepEqual(await receipt(requests[blocked]), { outcome: 'skipped', reason: 'actor_limit' });
    await change(owner, posts[blocked], 'declined', requests[blocked]);
    assert.equal(await reserve(requests[blocked], 'declined'), true);
  });

  await t.test('limits reset at midnight in Vietnam, independent of the database session timezone', async () => {
    const p = await post();
    const first = await change(b, p);
    assert.equal(await reserve(first), true);
    await db.query(`update teamup_mail_log set outcome='submitted',
        logged_at=((now() at time zone 'Asia/Ho_Chi_Minh')::date::timestamp at time zone 'Asia/Ho_Chi_Minh') - interval '1 second'
        where request_id=$1`, [first]);
    await change(b, p, 'cancelled', first);
    assert.equal(await reserve(await change(b, p)), true);
  });

  await t.test('stale sends become unknown, release in-flight credit and are never retried', async () => {
    const p = await post();
    const first = await change(b, p);
    assert.equal(await reserve(first), true);
    await db.query("update teamup_mail_log set logged_at=now()-interval '6 minutes' where request_id=$1", [first]);
    const next = await change(a, p);
    const { rows } = await db.query(`select count(*)::int n from teamup_mail_log
      where outcome='sending' and request_id<>$1 and logged_at >= date_trunc('day',now(),'Asia/Ho_Chi_Minh')`, [first]);
    assert.equal(await reserve(next, 'pending', rows[0].n + 1), true);
    assert.deepEqual(await receipt(first), { outcome: 'unknown', reason: 'stale' });
    assert.equal(await reserve(first), false);
    await change(b, p, 'cancelled', first);
    const reapplied = await change(b, p);
    assert.equal(await reserve(reapplied), false);
    assert.deepEqual(await receipt(reapplied), { outcome: 'skipped', reason: 'post_limit' });
    assert.equal(await reserve(await change(a, await post()), 'pending', 0), false);
    assert.equal((await receipt(ids.at(-1))).reason, 'quota');
  });
});
