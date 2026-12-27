-- Atomic per-session turn append, idempotency tracking, and scheduled expired-row cleanup.

create table if not exists public.cp_turn_idempotency (
  session_id text not null references public.cp_sessions(id) on delete cascade,
  idempotency_key text not null,
  status text not null check (status in ('in_progress', 'completed')),
  response jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (session_id, idempotency_key)
);

-- Ensure existing deployments also get the cascading foreign key.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'cp_turn_idempotency_session_id_fkey'
      and conrelid = 'public.cp_turn_idempotency'::regclass
  ) then
    delete from public.cp_turn_idempotency i
    where not exists (select 1 from public.cp_sessions s where s.id = i.session_id);

    alter table public.cp_turn_idempotency
      add constraint cp_turn_idempotency_session_id_fkey
      foreign key (session_id) references public.cp_sessions(id) on delete cascade;
  end if;
end;
$$;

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
#variable_conflict use_column
declare
  v_now timestamptz := now();
  v_existing public.cp_turn_idempotency%rowtype;
begin
  if p_session_id is null or length(p_session_id) = 0 or length(p_session_id) > 128 then
    raise exception 'invalid_session_id';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 8 or length(p_idempotency_key) > 128 then
    raise exception 'invalid_idempotency_key';
  end if;
  if p_ttl_sec is null or p_ttl_sec <= 0 then
    raise exception 'invalid_ttl';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_session_id));

  if not exists (
    select 1
    from public.cp_sessions s
    where s.id = p_session_id
      and s.expires_at > v_now
  ) then
    raise exception 'session_not_found';
  end if;

  select ti.* into v_existing
  from public.cp_turn_idempotency ti
  where ti.session_id = p_session_id
    and ti.idempotency_key = p_idempotency_key;

  if found and v_existing.expires_at > v_now then
    if v_existing.status = 'completed' then
      return query select 'completed'::text, v_existing.response;
      return;
    end if;
    return query select 'in_progress'::text, null::jsonb;
    return;
  end if;

  insert into public.cp_turn_idempotency as ti (
    session_id,
    idempotency_key,
    status,
    response,
    expires_at
  )
  values (
    p_session_id,
    p_idempotency_key,
    'in_progress',
    null,
    v_now + make_interval(secs => p_ttl_sec)
  )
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
  v_existing public.cp_turn_idempotency%rowtype;
  v_turns jsonb;
  v_scores jsonb;
begin
  if p_session_id is null or length(p_session_id) = 0 or length(p_session_id) > 128 then
    raise exception 'invalid_session_id';
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) < 8 or length(p_idempotency_key) > 128 then
    raise exception 'invalid_idempotency_key';
  end if;
  if p_ttl_sec is null or p_ttl_sec <= 0 then
    raise exception 'invalid_ttl';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_session_id));

  select * into v_session
  from public.cp_sessions s
  where s.id = p_session_id
    and s.expires_at > v_now
  for update;

  if not found then
    raise exception 'session_not_found';
  end if;

  -- Strictly-once guard: if this idempotency key already completed, return without duplicating turns.
  select ti.* into v_existing
  from public.cp_turn_idempotency ti
  where ti.session_id = p_session_id
    and ti.idempotency_key = p_idempotency_key;

  if found and v_existing.status = 'completed' and v_existing.expires_at > v_now then
    return next v_session;
    return;
  end if;

  select coalesce(jsonb_agg(sub.elem order by sub.ord), '[]'::jsonb)
  into v_turns
  from (
    select t.elem, t.ord
    from jsonb_array_elements(
      v_session.turns || jsonb_build_array(
        jsonb_build_object('role', 'user', 'content', left(coalesce(p_user_content, ''), 1200)),
        jsonb_build_object('role', 'assistant', 'content', left(coalesce(p_assistant_content, ''), 1200))
      )
    ) with ordinality as t(elem, ord)
    order by t.ord desc
    limit 20
  ) sub;

  select coalesce(jsonb_agg(sub.elem order by sub.ord), '[]'::jsonb)
  into v_scores
  from (
    select t.elem, t.ord
    from jsonb_array_elements(v_session.scores || jsonb_build_array(p_score)) with ordinality as t(elem, ord)
    order by t.ord desc
    limit 20
  ) sub;

  update public.cp_sessions s
  set turns = v_turns,
      scores = v_scores,
      scenario = coalesce(p_scenario, s.scenario),
      expires_at = v_now + make_interval(secs => p_ttl_sec)
  where s.id = p_session_id
  returning * into v_session;

  insert into public.cp_turn_idempotency (
    session_id,
    idempotency_key,
    status,
    response,
    expires_at
  )
  values (
    p_session_id,
    p_idempotency_key,
    'completed',
    p_response,
    v_now + make_interval(secs => p_ttl_sec)
  )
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
  if p_session_id is null or length(p_session_id) = 0 then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext(p_session_id));
  delete from public.cp_turn_idempotency ti
  where ti.session_id = p_session_id
    and ti.idempotency_key = p_idempotency_key
    and ti.status = 'in_progress';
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
create extension if not exists pg_cron;

do $$
begin
  if to_regclass('cron.job') is not null then
    if exists (select 1 from cron.job where jobname = 'cp_cleanup_expired_hourly') then
      perform cron.unschedule('cp_cleanup_expired_hourly');
    end if;
    perform cron.schedule(
      'cp_cleanup_expired_hourly',
      '0 * * * *',
      'select public.cp_cleanup_expired();'
    );
  end if;
end;
$$;
