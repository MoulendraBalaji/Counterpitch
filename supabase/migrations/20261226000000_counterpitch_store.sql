-- CounterPitch session and rate-limit store (server-side only via service_role).

create table if not exists public.cp_sessions (
  id text primary key,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  turns jsonb not null default '[]'::jsonb,
  scores jsonb not null default '[]'::jsonb,
  scenario text,
  constraint cp_sessions_turns_is_array check (jsonb_typeof(turns) = 'array'),
  constraint cp_sessions_scores_is_array check (jsonb_typeof(scores) = 'array')
);

create index if not exists idx_cp_sessions_expires_at
  on public.cp_sessions (expires_at);

alter table public.cp_sessions enable row level security;
revoke all on public.cp_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.cp_sessions to service_role;

create table if not exists public.cp_rate_limits (
  key text primary key,
  count integer not null default 0 check (count >= 0),
  expires_at timestamptz not null
);

create index if not exists idx_cp_rate_limits_expires_at
  on public.cp_rate_limits (expires_at);

alter table public.cp_rate_limits enable row level security;
revoke all on public.cp_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.cp_rate_limits to service_role;

create or replace function public.cp_check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_sec integer
)
returns table (
  allowed boolean,
  remaining integer,
  reset_sec integer
)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_count integer;
  v_expires_at timestamptz;
begin
  if p_key is null or length(p_key) = 0 or length(p_key) > 256 then
    raise exception 'invalid rate limit key';
  end if;
  if p_limit is null or p_limit <= 0 then
    raise exception 'invalid rate limit max';
  end if;
  if p_window_sec is null or p_window_sec <= 0 then
    raise exception 'invalid rate limit window';
  end if;

  insert into public.cp_rate_limits as r (key, count, expires_at)
  values (p_key, 1, v_now + make_interval(secs => p_window_sec))
  on conflict (key) do update
    set count = case
          when r.expires_at <= v_now then 1
          else r.count + 1
        end,
        expires_at = case
          when r.expires_at <= v_now then v_now + make_interval(secs => p_window_sec)
          else r.expires_at
        end
  returning r.count, r.expires_at into v_count, v_expires_at;

  return query
  select
    (v_count <= p_limit),
    greatest(0, p_limit - v_count),
    greatest(0, ceil(extract(epoch from (v_expires_at - v_now)))::integer);
end;
$$;

revoke execute on function public.cp_check_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.cp_check_rate_limit(text, integer, integer) to service_role;

create or replace function public.cp_cleanup_expired()
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_deleted_sessions integer := 0;
  v_deleted_limits integer := 0;
begin
  delete from public.cp_sessions where expires_at <= now();
  get diagnostics v_deleted_sessions = row_count;
  delete from public.cp_rate_limits where expires_at <= now();
  get diagnostics v_deleted_limits = row_count;
  return v_deleted_sessions + v_deleted_limits;
end;
$$;

revoke execute on function public.cp_cleanup_expired() from public, anon, authenticated;
grant execute on function public.cp_cleanup_expired() to service_role;
