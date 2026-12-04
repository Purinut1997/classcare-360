-- =============================================================================
-- Migration 0107: Online Exam Schedule Window, Anti-Cheat Proctoring & Resume
-- =============================================================================
-- Strictly additive & zero-downtime (Expand-and-Contract, Composite Multi-Tenant FKs, Immediate RLS).
-- Safe for existing open tabs using previous RPC/table contracts.
-- =============================================================================

-- 1. Expand public.online_exam_sessions with additive schedule & proctor columns
alter table public.online_exam_sessions
  add column if not exists available_from timestamptz,
  add column if not exists available_until timestamptz,
  add column if not exists anti_cheat_enabled boolean not null default true,
  add column if not exists max_violations integer not null default 2;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'online_exam_sessions_max_violations_check'
      and conrelid = 'public.online_exam_sessions'::regclass
  ) then
    alter table public.online_exam_sessions
      add constraint online_exam_sessions_max_violations_check
      check (max_violations >= 1 and max_violations <= 10);
  end if;
end $$;

-- 2. Expand public.online_exam_submissions with timer, resume & proctoring state
alter table public.online_exam_submissions
  add column if not exists started_at timestamptz,
  add column if not exists last_question_index integer not null default 0,
  add column if not exists proctor_status text not null default 'active',
  add column if not exists violation_count integer not null default 0,
  add column if not exists unlock_count integer not null default 0,
  add column if not exists unlocked_at timestamptz,
  add column if not exists unlocked_by uuid references public.profiles(id) on delete set null,
  add column if not exists last_heartbeat_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'online_exam_submissions_proctor_status_check'
      and conrelid = 'public.online_exam_submissions'::regclass
  ) then
    alter table public.online_exam_submissions
      add constraint online_exam_submissions_proctor_status_check
      check (proctor_status in ('active', 'warned', 'suspended'));
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'online_exam_submissions_violation_count_check'
      and conrelid = 'public.online_exam_submissions'::regclass
  ) then
    alter table public.online_exam_submissions
      add constraint online_exam_submissions_violation_count_check
      check (violation_count >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'online_exam_submissions_unlock_count_check'
      and conrelid = 'public.online_exam_submissions'::regclass
  ) then
    alter table public.online_exam_submissions
      add constraint online_exam_submissions_unlock_count_check
      check (unlock_count >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'online_exam_submissions_id_workspace_key'
      and conrelid = 'public.online_exam_submissions'::regclass
  ) then
    alter table public.online_exam_submissions
      add constraint online_exam_submissions_id_workspace_key
      unique (id, workspace_id);
  end if;
end $$;

-- 3. Create Multi-Tenant Anti-Cheat / Proctor Event Logs Table
create table if not exists public.online_exam_proctor_logs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  session_id uuid not null,
  submission_id uuid not null,
  student_id uuid,
  event_type text not null
    check (event_type in (
      'tab_switch',
      'app_background',
      'window_blur',
      'page_leave',
      'teacher_unlock',
      'teacher_note',
      'reconnect_resume'
    )),
  question_number integer,
  question_prompt text,
  violation_index integer not null default 0,
  teacher_note text,
  synced_behavior_record_id uuid,
  created_at timestamptz not null default now(),
  constraint online_exam_proctor_logs_session_workspace_fkey
    foreign key (session_id, workspace_id)
    references public.online_exam_sessions (id, workspace_id)
    on delete cascade,
  constraint online_exam_proctor_logs_submission_workspace_fkey
    foreign key (submission_id, workspace_id)
    references public.online_exam_submissions (id, workspace_id)
    on delete cascade,
  constraint online_exam_proctor_logs_student_workspace_fkey
    foreign key (student_id, workspace_id)
    references public.students (id, workspace_id)
    on delete set null (student_id)
);

create index if not exists online_exam_proctor_logs_workspace_session_idx
  on public.online_exam_proctor_logs (workspace_id, session_id, created_at desc);

create index if not exists online_exam_proctor_logs_workspace_submission_idx
  on public.online_exam_proctor_logs (workspace_id, submission_id, created_at desc);

alter table public.online_exam_proctor_logs enable row level security;

drop policy if exists "online_exam_proctor_logs_select_member" on public.online_exam_proctor_logs;
create policy "online_exam_proctor_logs_select_member"
on public.online_exam_proctor_logs
for select
to authenticated
using (
  public.is_superadmin()
  or public.is_workspace_member(workspace_id)
);

drop policy if exists "online_exam_proctor_logs_write_teacher" on public.online_exam_proctor_logs;
create policy "online_exam_proctor_logs_write_teacher"
on public.online_exam_proctor_logs
for all
to authenticated
using (
  public.is_superadmin()
  or public.has_workspace_role(workspace_id, array['teacher_owner', 'teacher_member'])
)
with check (
  public.is_superadmin()
  or public.has_workspace_role(workspace_id, array['teacher_owner', 'teacher_member'])
);

-- 4. Update join_online_exam_by_pin to enforce schedule window via server now()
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
  v_schedule_status text := 'open';
  v_now timestamptz := now();
  v_public_payload jsonb;
begin
  select *
  into v_session
  from public.online_exam_sessions
  where pin_code = trim(coalesce(p_pin, ''))
  limit 1;

  if v_session.id is null then
    return jsonb_build_object('found', false, 'error', 'ไม่พบห้องสอบจากรหัส PIN นี้');
  end if;

  if v_session.status = 'closed' then
    v_schedule_status := 'closed';
  elsif v_session.available_from is not null and v_now < v_session.available_from then
    v_schedule_status := 'not_started';
  elsif v_session.available_until is not null and v_now > v_session.available_until then
    v_schedule_status := 'expired';
  else
    v_schedule_status := 'open';
  end if;

  if v_schedule_status = 'open' then
    v_public_payload := v_session.exam_payload;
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
  else
    -- Do not leak questions when outside schedule window or room is closed
    v_public_payload := coalesce(v_session.exam_payload, '{}'::jsonb) || jsonb_build_object('questions', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'found', true,
    'session', jsonb_build_object(
      'id', v_session.id,
      'pin_code', v_session.pin_code,
      'mode', v_session.mode,
      'status', v_session.status,
      'current_question_index', v_session.current_question_index,
      'title', v_session.title,
      'subject_name', v_session.subject_name,
      'classroom_name', v_classroom_name,
      'exam_payload', v_public_payload,
      'time_limit_minutes', v_session.time_limit_minutes,
      'show_score_immediately', v_session.show_score_immediately,
      'available_from', v_session.available_from,
      'available_until', v_session.available_until,
      'anti_cheat_enabled', v_session.anti_cheat_enabled,
      'max_violations', v_session.max_violations,
      'schedule_status', v_schedule_status,
      'server_now', v_now
    ),
    'students', v_students
  );
end;
$$;

revoke all on function public.join_online_exam_by_pin(text) from public;
grant execute on function public.join_online_exam_by_pin(text) to anon, authenticated;

-- 5. Update submit_online_exam_attempt (preserves 0102 scaled scoring + enforces schedule & suspension)
create or replace function public.submit_online_exam_attempt(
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
  v_existing_proctor_status text;
  v_existing_answers jsonb := '{}'::jsonb;
  v_raw_last_q text;
  v_last_q_idx integer := null;
  v_old_proctor jsonb := '{}'::jsonb;
  v_new_proctor jsonb := null;
  v_final_answers jsonb := coalesce(p_answers, '{}'::jsonb);
  v_leaderboard jsonb := '[]'::jsonb;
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

  if v_session.available_from is not null and now() < v_session.available_from then
    raise exception 'exam_session_not_started';
  end if;

  if v_session.available_until is not null and now() > v_session.available_until + interval '15 seconds' then
    raise exception 'exam_session_expired';
  end if;

  if p_student_id is not null then
    select id into v_safe_student_id
    from public.students
    where id = p_student_id
      and workspace_id = v_session.workspace_id
    limit 1;
  end if;

  v_identity_key := lower(trim(coalesce(v_safe_code, v_safe_name)));

  select id, proctor_status, answers
  into v_submission_id, v_existing_proctor_status, v_existing_answers
  from public.online_exam_submissions
  where session_id = v_session.id
    and lower(trim(coalesce(nullif(student_code, ''), student_name))) = v_identity_key
  limit 1;

  if v_existing_proctor_status = 'suspended' then
    raise exception 'exam_submission_suspended';
  end if;

  v_raw_last_q := p_answers -> '__proctor' ->> 'lastQuestionIndex';
  if v_raw_last_q ~ '^\d+$' then
    v_last_q_idx := greatest(0, v_raw_last_q::integer);
  end if;

  v_old_proctor := case
    when jsonb_typeof(coalesce(v_existing_answers -> '__proctor', 'null'::jsonb)) = 'object'
      then v_existing_answers -> '__proctor'
    else '{}'::jsonb
  end;
  v_new_proctor := case
    when jsonb_typeof(coalesce(v_final_answers -> '__proctor', 'null'::jsonb)) = 'object'
      then v_final_answers -> '__proctor'
    else null
  end;

  if v_new_proctor is not null then
    if nullif(trim(coalesce(v_new_proctor ->> 'teacherNote', '')), '') is null
       and nullif(trim(coalesce(v_old_proctor ->> 'teacherNote', '')), '') is not null then
      v_new_proctor := v_new_proctor || jsonb_build_object('teacherNote', v_old_proctor -> 'teacherNote');
    end if;
    if nullif(trim(coalesce(v_new_proctor ->> 'syncedBehaviorRecordId', '')), '') is null
       and nullif(trim(coalesce(v_old_proctor ->> 'syncedBehaviorRecordId', '')), '') is not null then
      v_new_proctor := v_new_proctor || jsonb_build_object('syncedBehaviorRecordId', v_old_proctor -> 'syncedBehaviorRecordId');
    end if;
    v_final_answers := v_final_answers || jsonb_build_object('__proctor', v_new_proctor);
  elsif v_old_proctor <> '{}'::jsonb then
    v_final_answers := v_final_answers || jsonb_build_object('__proctor', v_old_proctor);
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
      last_question_index,
      started_at,
      last_heartbeat_at,
      submitted_at
    )
    values (
      v_session.workspace_id,
      v_session.id,
      v_safe_student_id,
      v_safe_code,
      v_safe_name,
      nullif(trim(coalesce(p_nickname, '')), ''),
      v_final_answers,
      coalesce(p_flagged, '[]'::jsonb),
      v_score,
      v_max_score,
      greatest(0, coalesce(p_live_points, 0)),
      coalesce(v_last_q_idx, 0),
      now(),
      now(),
      case when p_finalize then now() else null end
    )
    returning id into v_submission_id;
  else
    update public.online_exam_submissions
    set
      student_id = coalesce(v_safe_student_id, student_id),
      student_name = v_safe_name,
      nickname = coalesce(nullif(trim(coalesce(p_nickname, '')), ''), nickname),
      answers = v_final_answers,
      flagged_questions = coalesce(p_flagged, '[]'::jsonb),
      score = v_score,
      max_score = v_max_score,
      live_points = greatest(live_points, greatest(0, coalesce(p_live_points, 0))),
      last_question_index = coalesce(v_last_q_idx, last_question_index),
      started_at = coalesce(started_at, now()),
      last_heartbeat_at = now(),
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
    'live_points', greatest(0, coalesce(p_live_points, 0)),
    'leaderboard', v_leaderboard
  );
end;
$$;

revoke all on function public.submit_online_exam_attempt(text, text, text, uuid, text, jsonb, jsonb, integer, boolean) from public;
grant execute on function public.submit_online_exam_attempt(text, text, text, uuid, text, jsonb, jsonb, integer, boolean) to anon, authenticated;

-- 6. Resume or Start Attempt RPC (Restores progress seamlessly after network drop / reconnect)
create or replace function public.resume_or_start_online_exam_attempt(
  p_pin text,
  p_student_name text,
  p_student_code text default null,
  p_student_id uuid default null,
  p_nickname text default null,
  p_avatar text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.online_exam_sessions%rowtype;
  v_sub public.online_exam_submissions%rowtype;
  v_safe_name text := trim(coalesce(p_student_name, ''));
  v_safe_code text := nullif(trim(coalesce(p_student_code, '')), '');
  v_safe_student_id uuid := null;
  v_identity_key text;
  v_init_answers jsonb := '{}'::jsonb;
  v_is_resumed boolean := false;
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

  if v_session.available_from is not null and now() < v_session.available_from then
    raise exception 'exam_session_not_started';
  end if;

  if v_session.available_until is not null and now() > v_session.available_until then
    raise exception 'exam_session_expired';
  end if;

  if p_student_id is not null then
    select id into v_safe_student_id
    from public.students
    where id = p_student_id
      and workspace_id = v_session.workspace_id
    limit 1;
  end if;

  v_identity_key := lower(trim(coalesce(v_safe_code, v_safe_name)));

  select *
  into v_sub
  from public.online_exam_submissions
  where session_id = v_session.id
    and lower(trim(coalesce(nullif(student_code, ''), student_name))) = v_identity_key
  limit 1;

  if v_sub.id is null then
    if nullif(trim(coalesce(p_avatar, '')), '') is not null then
      v_init_answers := jsonb_build_object('__avatar', trim(p_avatar));
    end if;

    insert into public.online_exam_submissions (
      workspace_id,
      session_id,
      student_id,
      student_code,
      student_name,
      nickname,
      answers,
      started_at,
      last_heartbeat_at
    )
    values (
      v_session.workspace_id,
      v_session.id,
      v_safe_student_id,
      v_safe_code,
      v_safe_name,
      nullif(trim(coalesce(p_nickname, '')), ''),
      v_init_answers,
      now(),
      now()
    )
    returning * into v_sub;
  else
    v_is_resumed := true;
    update public.online_exam_submissions
    set
      student_id = coalesce(v_safe_student_id, student_id),
      started_at = coalesce(started_at, now()),
      last_heartbeat_at = now()
    where id = v_sub.id
    returning * into v_sub;

    if v_sub.submitted_at is null and v_sub.proctor_status <> 'suspended' then
      insert into public.online_exam_proctor_logs (
        workspace_id,
        session_id,
        submission_id,
        student_id,
        event_type,
        violation_index,
        teacher_note
      )
      values (
        v_session.workspace_id,
        v_session.id,
        v_sub.id,
        v_sub.student_id,
        'reconnect_resume',
        coalesce(v_sub.violation_count, 0),
        'เชื่อมต่อกลับมาทำข้อสอบต่อ'
      );
    end if;
  end if;

  return jsonb_build_object(
    'submission_id', v_sub.id,
    'answers', coalesce(v_sub.answers, '{}'::jsonb),
    'flagged_questions', coalesce(v_sub.flagged_questions, '[]'::jsonb),
    'live_points', coalesce(v_sub.live_points, 0),
    'started_at', coalesce(v_sub.started_at, now()),
    'last_question_index', coalesce(v_sub.last_question_index, 0),
    'proctor_status', coalesce(v_sub.proctor_status, 'active'),
    'violation_count', coalesce(v_sub.violation_count, 0),
    'unlock_count', coalesce(v_sub.unlock_count, 0),
    'unlocked_at', v_sub.unlocked_at,
    'submitted_at', v_sub.submitted_at,
    'score', case when v_session.show_score_immediately then v_sub.score else null end,
    'max_score', coalesce(v_sub.max_score, 0),
    'is_resumed', v_is_resumed,
    'server_now', now()
  );
end;
$$;

revoke all on function public.resume_or_start_online_exam_attempt(text, text, text, uuid, text, text) from public;
grant execute on function public.resume_or_start_online_exam_attempt(text, text, text, uuid, text, text) to anon, authenticated;

-- 7. Report Anti-Cheat Violation RPC (1st warn -> 2nd suspend + question log)
create or replace function public.report_online_exam_violation(
  p_pin text,
  p_student_name text,
  p_student_code text default null,
  p_event_type text default 'tab_switch',
  p_question_number integer default null,
  p_question_prompt text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.online_exam_sessions%rowtype;
  v_sub public.online_exam_submissions%rowtype;
  v_safe_name text := trim(coalesce(p_student_name, ''));
  v_safe_code text := nullif(trim(coalesce(p_student_code, '')), '');
  v_identity_key text;
  v_safe_event text := case
    when p_event_type in ('tab_switch', 'app_background', 'window_blur', 'page_leave') then p_event_type
    else 'tab_switch'
  end;
  v_max_violations integer;
  v_next_count integer;
  v_next_status text;
  v_log_id uuid;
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

  v_identity_key := lower(trim(coalesce(v_safe_code, v_safe_name)));

  select *
  into v_sub
  from public.online_exam_submissions
  where session_id = v_session.id
    and lower(trim(coalesce(nullif(student_code, ''), student_name))) = v_identity_key
  limit 1;

  if v_sub.id is null then
    insert into public.online_exam_submissions (
      workspace_id,
      session_id,
      student_code,
      student_name,
      started_at,
      last_heartbeat_at
    )
    values (
      v_session.workspace_id,
      v_session.id,
      v_safe_code,
      v_safe_name,
      now(),
      now()
    )
    returning * into v_sub;
  end if;

  v_max_violations := greatest(1, coalesce(v_session.max_violations, 2));

  if v_sub.proctor_status = 'suspended' or v_sub.submitted_at is not null then
    return jsonb_build_object(
      'submission_id', v_sub.id,
      'proctor_status', v_sub.proctor_status,
      'violation_count', v_sub.violation_count,
      'max_violations', v_max_violations,
      'log_id', null
    );
  end if;

  v_next_count := coalesce(v_sub.violation_count, 0) + 1;
  v_next_status := case when v_next_count >= v_max_violations then 'suspended' else 'warned' end;

  update public.online_exam_submissions
  set
    violation_count = v_next_count,
    proctor_status = v_next_status,
    last_heartbeat_at = now()
  where id = v_sub.id;

  insert into public.online_exam_proctor_logs (
    workspace_id,
    session_id,
    submission_id,
    student_id,
    event_type,
    question_number,
    question_prompt,
    violation_index
  )
  values (
    v_session.workspace_id,
    v_session.id,
    v_sub.id,
    v_sub.student_id,
    v_safe_event,
    p_question_number,
    left(nullif(trim(coalesce(p_question_prompt, '')), ''), 180),
    v_next_count
  )
  returning id into v_log_id;

  return jsonb_build_object(
    'submission_id', v_sub.id,
    'proctor_status', v_next_status,
    'violation_count', v_next_count,
    'max_violations', v_max_violations,
    'log_id', v_log_id
  );
end;
$$;

revoke all on function public.report_online_exam_violation(text, text, text, text, integer, text) from public;
grant execute on function public.report_online_exam_violation(text, text, text, text, integer, text) to anon, authenticated;

-- 8. Poll Proctor Status RPC (For suspended student waiting for teacher unlock)
create or replace function public.check_online_exam_proctor_status(
  p_pin text,
  p_student_name text,
  p_student_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.online_exam_sessions%rowtype;
  v_sub public.online_exam_submissions%rowtype;
  v_safe_name text := trim(coalesce(p_student_name, ''));
  v_safe_code text := nullif(trim(coalesce(p_student_code, '')), '');
  v_identity_key text;
  v_schedule_status text := 'open';
  v_now timestamptz := now();
begin
  select *
  into v_session
  from public.online_exam_sessions
  where pin_code = trim(coalesce(p_pin, ''))
  limit 1;

  if v_session.id is null then
    return jsonb_build_object('found', false);
  end if;

  if v_session.status = 'closed' then
    v_schedule_status := 'closed';
  elsif v_session.available_from is not null and v_now < v_session.available_from then
    v_schedule_status := 'not_started';
  elsif v_session.available_until is not null and v_now > v_session.available_until then
    v_schedule_status := 'expired';
  else
    v_schedule_status := 'open';
  end if;

  v_identity_key := lower(trim(coalesce(v_safe_code, v_safe_name)));

  select *
  into v_sub
  from public.online_exam_submissions
  where session_id = v_session.id
    and lower(trim(coalesce(nullif(student_code, ''), student_name))) = v_identity_key
  limit 1;

  return jsonb_build_object(
    'found', true,
    'proctor_status', coalesce(v_sub.proctor_status, 'active'),
    'violation_count', coalesce(v_sub.violation_count, 0),
    'unlock_count', coalesce(v_sub.unlock_count, 0),
    'unlocked_at', v_sub.unlocked_at,
    'reset_answers', case
      when lower(coalesce(v_sub.answers -> '__proctor' ->> 'resetAnswers', '')) = 'true' then true
      else false
    end,
    'session_status', v_session.status,
    'schedule_status', v_schedule_status,
    'server_now', v_now
  );
end;
$$;

revoke all on function public.check_online_exam_proctor_status(text, text, text) from public;
grant execute on function public.check_online_exam_proctor_status(text, text, text) to anon, authenticated;

-- 9. Teacher Unlock Suspended Student RPC (Authenticated Teachers Only)
create or replace function public.teacher_unlock_exam_submission(
  p_workspace_id uuid,
  p_session_id uuid,
  p_submission_id uuid,
  p_reset_answers boolean default false,
  p_teacher_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.online_exam_submissions%rowtype;
  v_note text := nullif(trim(coalesce(p_teacher_note, '')), '');
  v_avatar jsonb;
  v_next_unlock integer := 1;
  v_unlock_proctor jsonb;
begin
  if not (
    public.is_superadmin()
    or public.has_workspace_role(p_workspace_id, array['teacher_owner', 'teacher_member'])
  ) then
    raise exception 'permission_denied';
  end if;

  select *
  into v_sub
  from public.online_exam_submissions
  where id = p_submission_id
    and session_id = p_session_id
    and workspace_id = p_workspace_id
  limit 1;

  if v_sub.id is null then
    raise exception 'submission_not_found';
  end if;

  v_avatar := v_sub.answers -> '__avatar';
  v_next_unlock := coalesce(v_sub.unlock_count, 0) + 1;
  v_unlock_proctor := jsonb_build_object(
    'status', 'active',
    'violationCount', 0,
    'unlockCount', v_next_unlock,
    'unlockedAt', now(),
    'resetAnswers', coalesce(p_reset_answers, false)
  );

  update public.online_exam_submissions
  set
    proctor_status = 'active',
    violation_count = 0,
    unlock_count = v_next_unlock,
    unlocked_at = now(),
    unlocked_by = auth.uid(),
    answers = case
      when p_reset_answers then
        case
          when v_avatar is not null then
            jsonb_build_object('__avatar', v_avatar, '__proctor', v_unlock_proctor)
          else
            jsonb_build_object('__proctor', v_unlock_proctor)
        end
      else
        coalesce(answers, '{}'::jsonb) || jsonb_build_object(
          '__proctor',
          (
            case
              when jsonb_typeof(coalesce(answers -> '__proctor', 'null'::jsonb)) = 'object'
                then answers -> '__proctor'
              else '{}'::jsonb
            end
          ) || v_unlock_proctor
        )
    end,
    flagged_questions = case when p_reset_answers then '[]'::jsonb else flagged_questions end,
    score = case when p_reset_answers then 0 else score end,
    live_points = case when p_reset_answers then 0 else live_points end,
    submitted_at = case when p_reset_answers then null else submitted_at end,
    started_at = case when p_reset_answers then now() else coalesce(started_at, now()) end
  where id = v_sub.id
    and workspace_id = p_workspace_id
  returning * into v_sub;

  insert into public.online_exam_proctor_logs (
    workspace_id,
    session_id,
    submission_id,
    student_id,
    event_type,
    violation_index,
    teacher_note
  )
  values (
    p_workspace_id,
    p_session_id,
    v_sub.id,
    v_sub.student_id,
    'teacher_unlock',
    0,
    coalesce(
      v_note,
      case
        when p_reset_answers then 'ครูเปิดสิทธิ์ให้เริ่มทำข้อสอบใหม่'
        else 'ครูเปิดสิทธิ์ให้ทำข้อสอบต่อจากเดิม'
      end
    )
  );

  return jsonb_build_object(
    'submission_id', v_sub.id,
    'proctor_status', v_sub.proctor_status,
    'violation_count', v_sub.violation_count,
    'unlock_count', v_sub.unlock_count,
    'unlocked_at', v_sub.unlocked_at
  );
end;
$$;

revoke all on function public.teacher_unlock_exam_submission(uuid, uuid, uuid, boolean, text) from public;
grant execute on function public.teacher_unlock_exam_submission(uuid, uuid, uuid, boolean, text) to authenticated;
