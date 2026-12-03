-- Add guest practice and roster-verified scoring without changing existing session payloads.
alter table public.online_exam_participants add column guest_nickname text;

create function public.quiz_roster_numbers(p_workspace uuid, p_classroom uuid)
returns table(student_id uuid, roll_number text)
language sql stable set search_path = public as $$
  select s.id, coalesce(
    nullif(ltrim(trim(to_jsonb(s)->'metadata'->>'roll_no'), '0'), ''),
    row_number() over (order by s.student_code nulls last, s.id)::text
  )
  from public.students s
  where s.workspace_id = p_workspace and s.classroom_id = p_classroom and s.status = 'active';
$$;
revoke all on function public.quiz_roster_numbers(uuid,uuid) from public, anon, authenticated;

create or replace function public.issue_online_exam_codes(target_session_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.online_exam_sessions%rowtype; st record; participant public.online_exam_participants%rowtype;
  code text; output jsonb := '[]';
begin
  select * into s from public.online_exam_sessions where id = target_session_id for update;
  if s.id is null or auth.uid() is null or not public.has_workspace_capability(s.workspace_id, 'scores.write')
    or not public.can_access_workspace_scope(s.workspace_id, s.classroom_id) then raise exception 'exam_codes_not_allowed'; end if;
  if s.security_version < 2 or s.status = 'closed' or s.exam_payload->>'quizAccess' = 'practice' then raise exception 'exam_codes_session_unavailable'; end if;
  for st in select student.id,student.student_code,student.first_name,student.last_name,roster.roll_number
    from public.quiz_roster_numbers(s.workspace_id,s.classroom_id) roster
    join public.students student on student.id = roster.student_id
    order by length(roster.roll_number), roster.roll_number loop
    select * into participant from public.online_exam_participants where session_id = s.id and student_id = st.id;
    code := null;
    if participant.claimed_at is null then
      code := upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
      insert into public.online_exam_participants(workspace_id,session_id,student_id,entry_code_hash)
        values(s.workspace_id,s.id,st.id,encode(sha256(convert_to(code,'UTF8')),'hex'))
        on conflict(session_id,student_id) do update set entry_code_hash = excluded.entry_code_hash;
    end if;
    output := output || jsonb_build_array(jsonb_build_object('student_id',st.id,'name',st.first_name||' '||st.last_name,'student_code',st.student_code,'roll_number',st.roll_number,'entry_code',code,'claimed',participant.claimed_at is not null));
  end loop;
  return output;
end; $$;

create or replace function public.claim_online_exam_roster(p_pin text, p_entry_code text, p_roll_number text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.online_exam_sessions%rowtype; p public.online_exam_participants%rowtype; st public.students%rowtype; token text;
begin
  select * into s from public.online_exam_sessions where pin_code = trim(p_pin);
  if s.id is null or s.security_version < 2 or s.status = 'closed' or s.created_at < now()-interval '48 hours' then raise exception 'exam_session_unavailable'; end if;
  if s.exam_payload->>'quizAccess' = 'practice' then raise exception 'exam_practice_only'; end if;
  if p_entry_code is null or length(p_entry_code) > 64 then raise exception 'exam_personal_code_invalid'; end if;
  select * into p from public.online_exam_participants where session_id = s.id
    and entry_code_hash = encode(sha256(convert_to(upper(regexp_replace(p_entry_code,'[ -]','','g')),'UTF8')),'hex') for update;
  if p.id is null or p.finalized_at is not null then raise exception 'exam_personal_code_invalid'; end if;
  select * into st from public.students where id = p.student_id and workspace_id = s.workspace_id and classroom_id = s.classroom_id and status = 'active';
  if st.id is null then raise exception 'exam_student_not_in_room'; end if;
  if s.exam_payload->>'quizAccess' = 'graded' and (
    p_roll_number is null or trim(p_roll_number) !~ '^[0-9]{1,6}$' or
    not exists (select 1 from public.quiz_roster_numbers(s.workspace_id,s.classroom_id) r
                where r.student_id = st.id and r.roll_number = ltrim(trim(p_roll_number),'0'))
  ) then raise exception 'exam_roll_number_mismatch'; end if;
  token := gen_random_uuid()::text || gen_random_uuid()::text;
  update public.online_exam_participants set token_hash = encode(sha256(convert_to(token,'UTF8')),'hex'), claimed_at = coalesce(claimed_at,now()) where id = p.id and workspace_id = s.workspace_id;
  return jsonb_build_object('token',token,'student_id',st.id,'student_name',st.first_name||' '||st.last_name,'student_code',st.student_code);
end; $$;

revoke all on function public.claim_online_exam_roster(text,text,text) from public;
grant execute on function public.claim_online_exam_roster(text,text,text) to anon, authenticated;
-- Keep the public function used by already-open clients. New graded quizzes require the roster number.
create or replace function public.claim_online_exam_participant(p_pin text, p_entry_code text)
returns jsonb language sql security definer set search_path = public as $$
  select public.claim_online_exam_roster(p_pin, p_entry_code, null);
$$;

create function public.join_practice_quiz(p_pin text, p_nickname text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s public.online_exam_sessions%rowtype;
  token text := gen_random_uuid()::text || gen_random_uuid()::text;
  nickname text := trim(coalesce(p_nickname,''));
begin
  select * into s from public.online_exam_sessions where pin_code = trim(p_pin) for update;
  if s.id is null or s.security_version < 2 or s.mode <> 'live_quiz'
    or s.exam_payload->>'quizAccess' is distinct from 'practice' or s.status = 'closed'
    or s.created_at < now()-interval '48 hours' then raise exception 'exam_session_unavailable'; end if;
  if length(nickname) not between 1 and 32 then raise exception 'quiz_nickname_invalid'; end if;
  if (select count(*) from public.online_exam_participants where session_id = s.id) >= 300 then
    raise exception 'quiz_room_full';
  end if;
  insert into public.online_exam_participants(workspace_id,session_id,entry_code_hash,token_hash,claimed_at,guest_nickname)
    values(s.workspace_id,s.id,gen_random_uuid()::text,encode(sha256(convert_to(token,'UTF8')),'hex'),now(),nickname);
  return jsonb_build_object('token',token,'student_id',null,'student_name',nickname,'student_code',null);
end; $$;
revoke all on function public.join_practice_quiz(text,text) from public;
grant execute on function public.join_practice_quiz(text,text) to anon, authenticated;

create or replace function public.submit_online_exam_attempt_v2(
  p_pin text, p_participant_token text, p_answers jsonb default '{}', p_flagged jsonb default '[]',
  p_nickname text default null, p_finalize boolean default true
) returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.online_exam_sessions%rowtype; p public.online_exam_participants%rowtype; st public.students%rowtype;
  output jsonb; kv record; current_number text;
begin
  select * into s from public.online_exam_sessions where pin_code = trim(p_pin) for share;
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
  if p.student_id is not null then
    select * into st from public.students where id = p.student_id and workspace_id = s.workspace_id and classroom_id = s.classroom_id and status = 'active';
    if st.id is null then raise exception 'exam_student_not_in_room'; end if;
  elsif s.mode <> 'live_quiz' or s.exam_payload->>'quizAccess' is distinct from 'practice' then
    raise exception 'exam_student_not_in_room';
  end if;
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
  if p.student_id is null then
    -- Stable guest identity within this round, with a public display nickname and no student link.
    output := public._grade_online_exam_attempt(s.pin_code, 'guest:'||p.id::text, null, null, p.guest_nickname, p_answers, p_flagged, 0, p_finalize);
  else
    output := public._grade_online_exam_attempt(s.pin_code, st.first_name||' '||st.last_name, st.student_code, st.id, p_nickname, p_answers, p_flagged, 0, p_finalize);
  end if;
  update public.online_exam_participants set last_answers = p_answers, last_response = output,
    finalized_at = case when p_finalize then now() else null end where id = p.id and workspace_id = s.workspace_id;
  return output;
end; $$;
