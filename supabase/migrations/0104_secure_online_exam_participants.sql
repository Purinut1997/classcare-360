-- Expand-and-contract: legacy clients retain version 1 during the bounded grace period.
-- Updated clients explicitly create version 2 with personal codes; tighten the default after rollout.
alter table public.online_exam_sessions add column if not exists security_version smallint not null default 1;
alter table public.online_exam_sessions alter column security_version set default 1;
-- Freeze a rollout deadline at migration time. Old tabs cannot create legacy rounds indefinitely.
do $rollout$
begin
  execute format('alter table public.online_exam_sessions add column legacy_submission_deadline timestamptz default %L::timestamptz', now() + interval '24 hours');
end;
$rollout$;
create table public.online_exam_participants (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  session_id uuid not null,
  student_id uuid,
  entry_code_hash text not null,
  token_hash text,
  claimed_at timestamptz,
  last_answers jsonb not null default '{}',
  last_response jsonb,
  finalized_at timestamptz,
  unique(session_id, student_id),
  unique(session_id, entry_code_hash),
  foreign key(session_id, workspace_id) references public.online_exam_sessions(id, workspace_id) on delete cascade,
  foreign key(student_id, workspace_id) references public.students(id, workspace_id) on delete cascade
);
alter table public.online_exam_participants enable row level security;
-- Deliberately server-only: codes/tokens are returned through narrowly checked RPCs.
revoke all on public.online_exam_participants from anon, authenticated;

create or replace function public._grade_online_exam_attempt(
  p_pin text,
  p_student_name text,
  p_student_code text default null,
  p_student_id uuid default null,
  p_nickname text default null,
  p_answers jsonb default '{}'::jsonb,
  p_flagged jsonb default '[]'::jsonb,
  p_live_points integer default 0,
  p_finalize boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.online_exam_sessions%rowtype;
  v_keys jsonb;
  v_strictness text;
  v_scaled_max numeric;
  v_q jsonb;
  v_q_num text;
  v_q_type text;
  v_pts numeric;
  v_is_bonus boolean;
  v_raw_score numeric := 0;
  v_raw_max numeric := 0;
  v_score numeric(8,2) := 0;
  v_max_score numeric(8,2) := 0;
  v_ans jsonb;
  v_correct_single text;
  v_expected_multi text[];
  v_actual_multi text[];
  v_accepted_elem text;
  v_ans_norm text;
  v_matched boolean;
  v_safe_name text := trim(coalesce(p_student_name, ''));
  v_safe_code text := nullif(trim(coalesce(p_student_code, '')), '');
  v_safe_student_id uuid := null;
  v_identity_key text;
  v_submission_id uuid;
  v_leaderboard jsonb := '[]'::jsonb;
  v_server_live_points integer := 0;
begin
  if v_safe_name = '' then
    raise exception 'student_name_required';
  end if;

  select *
  into v_session
  from public.online_exam_sessions
  where pin_code = trim(coalesce(p_pin, ''))
  limit 1;

  if v_session.id is null then
    raise exception 'exam_session_not_found';
  end if;

  if v_session.status = 'closed' then
    raise exception 'exam_session_closed';
  end if;

  if p_student_id is not null then
    select id into v_safe_student_id
    from public.students
    where id = p_student_id
      and workspace_id = v_session.workspace_id
    limit 1;
  end if;

  v_keys := coalesce(v_session.answer_key_payload, '{}'::jsonb);
  v_strictness := coalesce(v_keys ->> 'strictness', 'normal');
  v_scaled_max := nullif((v_keys ->> 'scaledMaxScore')::numeric, 0);

  for v_q in
    select value
    from jsonb_array_elements(coalesce(v_keys -> 'questions', '[]'::jsonb))
  loop
    v_q_num := coalesce(v_q ->> 'number', '');
    v_q_type := coalesce(v_q ->> 'type', 'single_choice');
    v_pts := greatest(0, coalesce((v_q ->> 'rawPoints')::numeric, (v_q ->> 'points')::numeric, 1));
    v_is_bonus := coalesce((v_q ->> 'isBonus')::boolean, false);
    v_raw_max := v_raw_max + v_pts;

    if v_is_bonus then
      v_raw_score := v_raw_score + v_pts;
      continue;
    end if;

    v_ans := p_answers -> v_q_num;

    if v_ans is null or jsonb_typeof(v_ans) = 'null' then
      continue;
    end if;

    if v_q_type = 'single_choice' then
      v_correct_single := upper(trim(coalesce(v_q ->> 'correctChoice', '')));
      if v_correct_single <> '' and upper(trim(coalesce(p_answers ->> v_q_num, ''))) = v_correct_single then
        v_raw_score := v_raw_score + v_pts;
      end if;
    elsif v_q_type = 'multiple_choice' then
      select coalesce(array_agg(upper(trim(val)) order by upper(trim(val))), array[]::text[])
      into v_expected_multi
      from jsonb_array_elements_text(coalesce(v_q -> 'correctChoices', '[]'::jsonb)) as val
      where trim(val) <> '';

      if jsonb_typeof(v_ans) = 'array' then
        select coalesce(array_agg(upper(trim(val)) order by upper(trim(val))), array[]::text[])
        into v_actual_multi
        from jsonb_array_elements_text(v_ans) as val
        where trim(val) <> '';
      else
        v_actual_multi := array[upper(trim(coalesce(p_answers ->> v_q_num, '')))];
      end if;

      if cardinality(v_expected_multi) > 0 and v_expected_multi = v_actual_multi then
        v_raw_score := v_raw_score + v_pts;
      end if;
    elsif v_q_type = 'short_answer' then
      v_ans_norm := public.normalize_exam_answer_text(p_answers ->> v_q_num, v_strictness);
      v_matched := false;
      if v_ans_norm <> '' then
        for v_accepted_elem in
          select val
          from jsonb_array_elements_text(coalesce(v_q -> 'acceptedTextAnswers', '[]'::jsonb)) as val
        loop
          if public.normalize_exam_answer_text(v_accepted_elem, v_strictness) = v_ans_norm then
            v_matched := true;
            exit;
          end if;
        end loop;
      end if;
      if v_matched then
        v_raw_score := v_raw_score + v_pts;
      end if;
    end if;
  end loop;

  if v_scaled_max is not null and v_scaled_max > 0 and v_raw_max > 0 then
    v_max_score := round(v_scaled_max, 2);
    v_score := least(v_max_score, round((v_raw_score / v_raw_max) * v_scaled_max, 2));
  else
    v_max_score := round(v_raw_max, 2);
    v_score := round(v_raw_score, 2);
  end if;

  v_server_live_points := case when v_session.mode = 'live_quiz' then least(2147483647, round(v_score * 1000))::integer else 0 end;
  -- Internal identity is immutable for secured rounds, even with duplicate/missing school codes.
  if v_session.security_version >= 2 then v_safe_code := 'participant:' || v_safe_student_id::text; end if;
  v_safe_code := coalesce(v_safe_code, case when v_safe_student_id is not null then 'id:' || v_safe_student_id::text end);
  v_identity_key := lower(trim(coalesce(v_safe_code, v_safe_name)));

  select id
  into v_submission_id
  from public.online_exam_submissions
  where session_id = v_session.id
    and lower(trim(coalesce(nullif(student_code, ''), student_name))) = v_identity_key
  limit 1;

  if v_submission_id is null then
    insert into public.online_exam_submissions (
      workspace_id,
      session_id,
      student_id,
      student_code,
      student_name,
      nickname,
      answers,
      flagged_questions,
      score,
      max_score,
      live_points,
      submitted_at
    )
    values (
      v_session.workspace_id,
      v_session.id,
      v_safe_student_id,
      v_safe_code,
      v_safe_name,
      nullif(trim(coalesce(p_nickname, '')), ''),
      coalesce(p_answers, '{}'::jsonb),
      coalesce(p_flagged, '[]'::jsonb),
      v_score,
      v_max_score,
      v_server_live_points,
      case when p_finalize then now() else null end
    )
    returning id into v_submission_id;
  else
    update public.online_exam_submissions
    set
      student_id = coalesce(v_safe_student_id, student_id),
      student_name = v_safe_name,
      nickname = coalesce(nullif(trim(coalesce(p_nickname, '')), ''), nickname),
      answers = coalesce(p_answers, '{}'::jsonb),
      flagged_questions = coalesce(p_flagged, '[]'::jsonb),
      score = v_score,
      max_score = v_max_score,
      live_points = v_server_live_points,
      submitted_at = case when p_finalize then coalesce(submitted_at, now()) else submitted_at end
    where id = v_submission_id;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'submission_id', sub.id,
        'display_name', coalesce(nullif(sub.nickname, ''), sub.student_name),
        'live_points', sub.live_points,
        'score', sub.score
      )
      order by sub.live_points desc, sub.score desc, sub.created_at asc
    ),
    '[]'::jsonb
  )
  into v_leaderboard
  from (
    select id, nickname, student_name, live_points, score, created_at
    from public.online_exam_submissions
    where session_id = v_session.id
    order by live_points desc, score desc, created_at asc
    limit 10
  ) sub;

  return jsonb_build_object(
    'submission_id', v_submission_id,
    'score', case when v_session.show_score_immediately then v_score else null end,
    'max_score', v_max_score,
    'live_points', v_server_live_points,
    'leaderboard', case when v_session.mode = 'live_quiz' or v_session.show_score_immediately then v_leaderboard else '[]'::jsonb end
  );
end;
$$;
revoke all on function public._grade_online_exam_attempt(text,text,text,uuid,text,jsonb,jsonb,integer,boolean) from public, anon, authenticated;

create or replace function public.join_online_exam_by_pin(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.online_exam_sessions%rowtype;
  v_students jsonb := '[]'::jsonb;
  v_classroom_name text := null;
begin
  select *
  into v_session
  from public.online_exam_sessions
  where pin_code = trim(coalesce(p_pin, ''))
  limit 1;

  if v_session.id is null then
    return jsonb_build_object('found', false, 'error', 'ไม่พบห้องสอบจากรหัส PIN นี้');
  end if;

  if v_session.status = 'closed' or v_session.created_at < now()-interval '48 hours'
    or (v_session.security_version < 2 and (v_session.legacy_submission_deadline is null or now() > v_session.legacy_submission_deadline)) then
    return jsonb_build_object('found', false, 'error', 'ห้องสอบนี้ปิดรับคำตอบแล้ว');
  end if;

  if v_session.classroom_id is not null then
    select name into v_classroom_name
    from public.classrooms
    where id = v_session.classroom_id
      and workspace_id = v_session.workspace_id;

    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', s.id,
          'student_code', coalesce(s.student_code, ''),
          'first_name', s.first_name,
          'last_name', s.last_name
        )
        order by s.student_code nulls last, s.first_name
      ),
      '[]'::jsonb
    )
    into v_students
    from public.students s
    where s.workspace_id = v_session.workspace_id
      and s.classroom_id = v_session.classroom_id
      and s.status = 'active';
  end if;

  return jsonb_build_object(
    'found', true,
    'session', jsonb_build_object(
      'id', v_session.id,
      'pin_code', v_session.pin_code,
      'mode', v_session.mode,
      'security_version', v_session.security_version,
      'status', v_session.status,
      'current_question_index', v_session.current_question_index,
      'title', v_session.title,
      'subject_name', v_session.subject_name,
      'classroom_name', v_classroom_name,
      'exam_payload', v_session.exam_payload,
      'time_limit_minutes', v_session.time_limit_minutes,
      'show_score_immediately', v_session.show_score_immediately
    ),
    'students', case when v_session.security_version >= 2 then '[]'::jsonb else v_students end
  );
end;
$$;

create or replace function public.issue_online_exam_codes(target_session_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.online_exam_sessions%rowtype; st record; participant public.online_exam_participants%rowtype;
  code text; output jsonb := '[]';
begin
  select * into s from public.online_exam_sessions where id = target_session_id for update;
  if s.id is null or auth.uid() is null or not public.has_workspace_capability(s.workspace_id, 'scores.write')
    or not public.can_access_workspace_scope(s.workspace_id, s.classroom_id) then raise exception 'exam_codes_not_allowed'; end if;
  if s.security_version < 2 or s.status = 'closed' then raise exception 'exam_codes_session_unavailable'; end if;
  for st in select id,student_code,first_name,last_name from public.students where workspace_id = s.workspace_id
    and classroom_id = s.classroom_id and status = 'active' order by id loop
    select * into participant from public.online_exam_participants where session_id = s.id and student_id = st.id;
    code := null;
    if participant.claimed_at is null then
      code := upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
      insert into public.online_exam_participants(workspace_id,session_id,student_id,entry_code_hash)
        values(s.workspace_id,s.id,st.id,encode(sha256(convert_to(code,'UTF8')),'hex'))
        on conflict(session_id,student_id) do update set entry_code_hash = excluded.entry_code_hash;
    end if;
    output := output || jsonb_build_array(jsonb_build_object('student_id',st.id,'name',st.first_name||' '||st.last_name,'student_code',st.student_code,'entry_code',code,'claimed',participant.claimed_at is not null));
  end loop;
  return output;
end; $$;
revoke all on function public.issue_online_exam_codes(uuid) from public, anon;
grant execute on function public.issue_online_exam_codes(uuid) to authenticated;

create or replace function public.claim_online_exam_participant(p_pin text, p_entry_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.online_exam_sessions%rowtype; p public.online_exam_participants%rowtype; st public.students%rowtype; token text;
begin
  select * into s from public.online_exam_sessions where pin_code = trim(p_pin);
  if s.id is null or s.security_version < 2 or s.status = 'closed' or s.created_at < now()-interval '48 hours' then raise exception 'exam_session_unavailable'; end if;
  if p_entry_code is null or length(p_entry_code) > 64 then raise exception 'exam_personal_code_invalid'; end if;
  select * into p from public.online_exam_participants where session_id = s.id
    and entry_code_hash = encode(sha256(convert_to(upper(regexp_replace(p_entry_code,'[ -]','','g')),'UTF8')),'hex') for update;
  if p.id is null or p.finalized_at is not null then raise exception 'exam_personal_code_invalid'; end if;
  select * into st from public.students where id = p.student_id and workspace_id = s.workspace_id and classroom_id = s.classroom_id and status = 'active';
  if st.id is null then raise exception 'exam_student_not_in_room'; end if;
  token := gen_random_uuid()::text || gen_random_uuid()::text;
  update public.online_exam_participants set token_hash = encode(sha256(convert_to(token,'UTF8')),'hex'), claimed_at = coalesce(claimed_at,now()) where id = p.id and workspace_id = s.workspace_id;
  return jsonb_build_object('token',token,'student_id',st.id,'student_name',st.first_name||' '||st.last_name,'student_code',st.student_code);
end; $$;
revoke all on function public.claim_online_exam_participant(text,text) from public;
grant execute on function public.claim_online_exam_participant(text,text) to anon,authenticated;

create or replace function public.submit_online_exam_attempt_v2(
  p_pin text, p_participant_token text, p_answers jsonb default '{}', p_flagged jsonb default '[]',
  p_nickname text default null, p_finalize boolean default true
) returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.online_exam_sessions%rowtype; p public.online_exam_participants%rowtype; st public.students%rowtype;
  output jsonb; kv record; current_number text;
begin
  select * into s from public.online_exam_sessions where pin_code = trim(p_pin);
  if s.id is null or s.security_version < 2 or s.status = 'closed' or s.created_at < now()-interval '48 hours' then raise exception 'exam_session_unavailable'; end if;
  if p_participant_token is null or length(p_participant_token) > 200 then raise exception 'exam_participant_token_required'; end if;
  select * into p from public.online_exam_participants where session_id = s.id
    and token_hash = encode(sha256(convert_to(p_participant_token,'UTF8')),'hex') for update;
  if p.id is null then raise exception 'exam_participant_token_invalid'; end if;
  if jsonb_typeof(p_flagged) is distinct from 'array' or octet_length(p_flagged::text) > 16384 then raise exception 'exam_flags_invalid'; end if;
  if jsonb_typeof(p_answers) is distinct from 'object' or octet_length(p_answers::text) > 1048576 then raise exception 'exam_answers_invalid'; end if;
  if p.finalized_at is not null then
    if p.last_answers = p_answers then return p.last_response; end if;
    raise exception 'exam_submission_finalized';
  end if;
  if s.mode = 'mobile_exam' and p_finalize is distinct from true then raise exception 'exam_final_submission_required'; end if;
  if s.mode = 'mobile_exam' and (s.status <> 'active' or (s.time_limit_minutes > 0 and now() > s.created_at + s.time_limit_minutes * interval '1 minute')) then raise exception 'exam_time_expired'; end if;
  select * into st from public.students where id = p.student_id and workspace_id = s.workspace_id and classroom_id = s.classroom_id and status = 'active';
  if st.id is null then raise exception 'exam_student_not_in_room'; end if;
  if s.mode = 'live_quiz' then
    current_number := s.exam_payload->'questions'->s.current_question_index->>'number';
    for kv in select key,value from jsonb_each(p_answers) loop
      if p.last_answers ? kv.key then
        if p.last_answers->kv.key is distinct from kv.value then raise exception 'exam_answer_already_locked'; end if;
      elsif s.status <> 'active' or kv.key is distinct from current_number then raise exception 'exam_question_not_open'; end if;
    end loop;
    for kv in select key,value from jsonb_each(p.last_answers) loop
      if p_answers->kv.key is distinct from kv.value then raise exception 'exam_answer_already_locked'; end if;
    end loop;
  end if;
  output := public._grade_online_exam_attempt(s.pin_code, st.first_name||' '||st.last_name, st.student_code, st.id, p_nickname, p_answers, p_flagged, 0, p_finalize);
  update public.online_exam_participants set last_answers = p_answers, last_response = output,
    finalized_at = case when p_finalize then now() else null end where id = p.id and workspace_id = s.workspace_id;
  return output;
end; $$;
revoke all on function public.submit_online_exam_attempt_v2(text,text,jsonb,jsonb,text,boolean) from public;
grant execute on function public.submit_online_exam_attempt_v2(text,text,jsonb,jsonb,text,boolean) to anon,authenticated;

-- Keep the old RPC shape while existing sessions drain. It cannot write new secured rounds.
create or replace function public.submit_online_exam_attempt(
  p_pin text, p_student_name text, p_student_code text default null, p_student_id uuid default null,
  p_nickname text default null, p_answers jsonb default '{}', p_flagged jsonb default '[]',
  p_live_points integer default 0, p_finalize boolean default true
) returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.online_exam_sessions%rowtype; existing public.online_exam_submissions%rowtype;
begin
  select * into s from public.online_exam_sessions where pin_code = trim(p_pin);
  if s.id is null or s.security_version >= 2 then raise exception 'exam_personal_code_required'; end if;
  if s.legacy_submission_deadline is null or now() > s.legacy_submission_deadline or s.created_at < now()-interval '24 hours' then raise exception 'exam_legacy_session_expired'; end if;
  if p_student_id is not null and not exists(select 1 from public.students where id = p_student_id and workspace_id = s.workspace_id and classroom_id = s.classroom_id) then raise exception 'exam_student_not_in_room'; end if;
  select * into existing from public.online_exam_submissions where session_id = s.id
    and lower(trim(coalesce(nullif(student_code,''),student_name))) = lower(trim(coalesce(nullif(p_student_code,''),p_student_name))) for update;
  if existing.submitted_at is not null then raise exception 'exam_submission_finalized'; end if;
  return public._grade_online_exam_attempt(p_pin,p_student_name,p_student_code,p_student_id,p_nickname,p_answers,p_flagged,0,p_finalize);
end; $$;


create or replace function public.get_live_quiz_public_state(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.online_exam_sessions%rowtype;
  v_participant_count integer := 0;
  v_answered_count integer := 0;
  v_q_key text;
  v_revealed_correct jsonb := null;
  v_leaderboard jsonb := '[]'::jsonb;
begin
  select *
  into v_session
  from public.online_exam_sessions
  where pin_code = trim(coalesce(p_pin, ''))
  limit 1;

  if v_session.id is null or v_session.mode <> 'live_quiz' or v_session.created_at < now()-interval '48 hours'
    or (v_session.security_version < 2 and (v_session.legacy_submission_deadline is null or now() > v_session.legacy_submission_deadline)) then
    return jsonb_build_object('found', false);
  end if;

  select count(*) into v_participant_count
  from public.online_exam_submissions
  where session_id = v_session.id;

  select q -> 'number'
  into v_q_key
  from (
    select value as q, ordinality - 1 as idx
    from jsonb_array_elements(coalesce(v_session.exam_payload -> 'questions', '[]'::jsonb)) with ordinality
  ) items
  where items.idx = v_session.current_question_index
  limit 1;

  v_q_key := trim(both '"' from coalesce(v_q_key::text, ''));

  if v_q_key <> '' then
    select count(*) into v_answered_count
    from public.online_exam_submissions
    where session_id = v_session.id
      and answers ? v_q_key;
  end if;

  if v_session.status = 'revealed' and v_q_key <> '' then
    select jsonb_build_object(
      'number', coalesce(q ->> 'number', v_q_key),
      'correctChoice', q -> 'correctChoice',
      'correctChoices', q -> 'correctChoices',
      'acceptedTextAnswers', q -> 'acceptedTextAnswers'
    )
    into v_revealed_correct
    from jsonb_array_elements(coalesce(v_session.answer_key_payload -> 'questions', '[]'::jsonb)) as q
    where (q ->> 'number') = v_q_key
    limit 1;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'submission_id', sub.id,
        'display_name', coalesce(nullif(sub.nickname, ''), sub.student_name),
        'live_points', sub.live_points,
        'score', sub.score
      )
      order by sub.live_points desc, sub.score desc, sub.created_at asc
    ),
    '[]'::jsonb
  )
  into v_leaderboard
  from (
    select id, nickname, student_name, live_points, score, created_at
    from public.online_exam_submissions
    where session_id = v_session.id
    order by live_points desc, score desc, created_at asc
    limit 10
  ) sub;

  return jsonb_build_object(
    'found', true,
    'status', v_session.status,
    'mode', v_session.mode,
    'current_question_index', v_session.current_question_index,
    'participant_count', v_participant_count,
    'answered_count', v_answered_count,
    'revealed_correct', v_revealed_correct,
    'leaderboard', v_leaderboard
  );
end;
$$;
