-- Atomic per-session turn append, idempotency tracking, and scheduled expired-row cleanup.

create table if not exists public.cp_turn_idempotency (
  session_id text not null,
  idempotency_key text not null,
  status text not null check (status in ('in_progress', 'completed')),
  response jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (session_id, idempotency_key)
);

create index if not exists idx_cp_turn_idempotency_expires_at
  on public.cp_turn_idempotency (expires_at);

alter table public.cp_turn_idempotency enable row level security;
revoke all on public.cp_turn_idempotency from public, anon, authenticated;
grant select, insert, update, delete on public.cp_turn_idempotency to service_role;

create or replace function public.cp_begin_turn(
  p_session_id text,
  p_idempotency_key text,
  p_ttl_sec integer default 3600
)
returns table (
  state text,
  response jsonb
)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_existing public.cp_turn_idempotency%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext(p_session_id));

  select * into v_existing
  from public.cp_turn_idempotency
  where session_id = p_session_id
    and idempotency_key = p_idempotency_key;

  if found and v_existing.expires_at > v_now then
    if v_existing.status = 'completed' then
      return query select 'completed'::text, v_existing.response;
      return;
    end if;
    return query select 'in_progress'::text, null::jsonb;
    return;
  end if;

  insert into public.cp_turn_idempotency (session_id, idempotency_key, status, response, expires_at)
  values (p_session_id, p_idempotency_key, 'in_progress', null, v_now + make_interval(secs => p_ttl_sec))
  on conflict (session_id, idempotency_key) do update
    set status = 'in_progress',
        response = null,
        expires_at = v_now + make_interval(secs => p_ttl_sec);

  return query select 'acquired'::text, null::jsonb;
end;
$$;

revoke execute on function public.cp_begin_turn(text, text, integer) from public, anon, authenticated;
grant execute on function public.cp_begin_turn(text, text, integer) to service_role;

create or replace function public.cp_append_turn_atomic(
  p_session_id text,
  p_idempotency_key text,
  p_user_content text,
  p_assistant_content text,
  p_score jsonb,
  p_scenario text,
  p_response jsonb,
  p_ttl_sec integer default 3600
)
returns setof public.cp_sessions
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_now timestamptz := now();
  v_session public.cp_sessions%rowtype;
  v_turns jsonb;
  v_scores jsonb;
begin
  perform pg_advisory_xact_lock(hashtext(p_session_id));

  select * into v_session
  from public.cp_sessions
  where id = p_session_id
    and expires_at > v_now
  for update;

  if not found then
    raise exception 'session_not_found';
  end if;

  select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb)
  into v_turns
  from (
    select elem, ord
    from jsonb_array_elements(
      v_session.turns || jsonb_build_array(
        jsonb_build_object('role', 'user', 'content', left(p_user_content, 1200)),
        jsonb_build_object('role', 'assistant', 'content', left(p_assistant_content, 1200))
      )
    ) with ordinality as t(elem, ord)
    order by ord desc
    limit 20
  ) sub;

  select coalesce(jsonb_agg(elem order by ord), '[]'::jsonb)
  into v_scores
  from (
    select elem, ord
    from jsonb_array_elements(v_session.scores || jsonb_build_array(p_score)) with ordinality as t(elem, ord)
    order by ord desc
    limit 20
  ) sub;

  update public.cp_sessions
  set turns = v_turns,
      scores = v_scores,
      scenario = coalesce(p_scenario, scenario),
      expires_at = v_now + make_interval(secs => p_ttl_sec)
  where id = p_session_id
  returning * into v_session;

  insert into public.cp_turn_idempotency (session_id, idempotency_key, status, response, expires_at)
  values (p_session_id, p_idempotency_key, 'completed', p_response, v_now + make_interval(secs => p_ttl_sec))
  on conflict (session_id, idempotency_key) do update
    set status = 'completed',
        response = p_response,
        expires_at = v_now + make_interval(secs => p_ttl_sec);

  return next v_session;
end;
$$;

revoke execute on function public.cp_append_turn_atomic(text, text, text, text, jsonb, text, jsonb, integer) from public, anon, authenticated;
grant execute on function public.cp_append_turn_atomic(text, text, text, text, jsonb, text, jsonb, integer) to service_role;

create or replace function public.cp_release_turn(
  p_session_id text,
  p_idempotency_key text
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtext(p_session_id));
  delete from public.cp_turn_idempotency
  where session_id = p_session_id
    and idempotency_key = p_idempotency_key
    and status = 'in_progress';
end;
$$;

revoke execute on function public.cp_release_turn(text, text) from public, anon, authenticated;
grant execute on function public.cp_release_turn(text, text) to service_role;

create or replace function public.cp_cleanup_expired()
returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_deleted_sessions integer := 0;
  v_deleted_limits integer := 0;
  v_deleted_idem integer := 0;
begin
  delete from public.cp_sessions where expires_at <= now();
  get diagnostics v_deleted_sessions = row_count;
  delete from public.cp_rate_limits where expires_at <= now();
  get diagnostics v_deleted_limits = row_count;
  delete from public.cp_turn_idempotency where expires_at <= now();
  get diagnostics v_deleted_idem = row_count;
  return v_deleted_sessions + v_deleted_limits + v_deleted_idem;
end;
$$;

revoke execute on function public.cp_cleanup_expired() from public, anon, authenticated;
grant execute on function public.cp_cleanup_expired() to service_role;

-- Schedule hourly cleanup via pg_cron (idempotent).
create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cp_cleanup_expired_hourly') then
    perform cron.unschedule('cp_cleanup_expired_hourly');
  end if;
  perform cron.schedule(
    'cp_cleanup_expired_hourly',
    '0 * * * *',
    $job$select public.cp_cleanup_expired();$job$
  );
end;
$$;
