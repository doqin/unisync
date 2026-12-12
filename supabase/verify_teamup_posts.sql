-- Chạy sau 0016 trên PostgreSQL dev. Không lưu dữ liệu kiểm thử.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  g uuid := gen_random_uuid();
  p uuid;
  post jsonb;
begin
  insert into auth.users(id,email) values (u,u::text||'@test.edu.vn');
  insert into groups(id,name,type) values (g,'Lập trình','course');
  insert into group_members(group_id,user_id,status) values (g,u,'approved');
  post := save_teamup(u,g,null,'create',jsonb_build_object('title','Đồ án', 'description','Web',
    'roles_needed',array['Kiểm thử'],'slots',2,'deadline',now()+interval '1 day'));
  p := (post->>'id')::uuid;
  assert (select count(*)=1 from list_teamups(u,g,null,'open','do an'));
  assert (select count(*)=0 from list_teamups(gen_random_uuid(),g));
  assert (select count(*)=0 from list_teamups(u,g,null,null,'%'));
  assert save_teamup(u,g,p,'edit','{"slots":3}'::jsonb)->>'slots'='3';
  update teamup_posts set deadline=now()-interval '1 second' where id=p;
  assert (select count(*)=1 from list_teamups(u,g,null,'closed'));
  begin
    perform save_teamup(u,g,p,'edit','{"slots":2}');
    raise exception 'expired post edited';
  exception when sqlstate 'PT409' then null;
  end;
  perform save_teamup(u,g,p,'delete','{}');
  assert not exists (select from teamup_posts where id=p);
end;
$$;
rollback;
