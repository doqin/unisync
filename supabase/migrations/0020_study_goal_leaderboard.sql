-- Mục tiêu học mỗi ngày (FR-STU-08) và bảng xếp hạng nhóm (FR-STU-09) – phụ trách: Minh Trọng.

-- Số phút muốn học mỗi ngày; null = chưa đặt mục tiêu.
alter table public.profiles
  add column study_daily_goal integer
  check (study_daily_goal is null or study_daily_goal between 5 and 720);

-- Tổng thời gian tập trung của từng thành viên đã duyệt trong nhóm, tính các phiên HOÀN THÀNH trong
-- [p_since, p_until) (phiên thuộc về lúc hoàn thành, xem backend/src/lib/study.js). Bỏ tài khoản bị khóa
-- và người không học phút nào. Điều kiện trên `started_at` để dùng được study_sessions_user_idx
-- (480 = thời lượng tối đa của một phiên).
create or replace function public.study_leaderboard(
  p_group uuid, p_since timestamptz, p_until timestamptz
) returns table (user_id uuid, minutes bigint, sessions bigint)
language sql stable security invoker set search_path = public as $$
  select s.user_id, sum(s.duration_minutes)::bigint, count(*)::bigint
  from public.group_members m
  join public.profiles p on p.id = m.user_id and not p.is_locked
  join public.study_sessions s on s.user_id = m.user_id
  where m.group_id = p_group
    and m.status = 'approved'
    and s.started_at >= p_since - interval '480 minutes'
    and s.started_at < p_until
    and s.started_at + make_interval(mins => s.duration_minutes) >= p_since
    and s.started_at + make_interval(mins => s.duration_minutes) < p_until
  group by s.user_id
$$;

revoke all on function public.study_leaderboard(uuid, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.study_leaderboard(uuid, timestamptz, timestamptz) to service_role;
