-- Store the active sparring question per session and persist the next question atomically on turn append.

alter table public.cp_sessions
  add column if not exists current_question text;

-- Drop old 8-argument overload to avoid PostgREST RPC ambiguity when adding p_current_question.
drop function if exists public.cp_append_turn_atomic(text, text, text, text, jsonb, text, jsonb, integer);

create or replace function public.cp_append_turn_atomic(
  p_session_id text,
  p_idempotency_key text,
  p_user_content text,
  p_assistant_content text,
  p_score jsonb,
  p_scenario text,
  p_response jsonb,
  p_ttl_sec integer default 3600,
  p_current_question text default null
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
      current_question = coalesce(nullif(left(btrim(p_current_question), 500), ''), s.current_question),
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

revoke execute on function public.cp_append_turn_atomic(text, text, text, text, jsonb, text, jsonb, integer, text) from public, anon, authenticated;
grant execute on function public.cp_append_turn_atomic(text, text, text, text, jsonb, text, jsonb, integer, text) to service_role;
