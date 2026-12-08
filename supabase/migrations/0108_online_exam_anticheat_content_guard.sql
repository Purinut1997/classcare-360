-- =============================================================================
-- Migration 0108: Online Exam Content Guard & Capture Violation Event Types
-- =============================================================================
-- Strictly additive & zero-downtime (Expand-and-Contract, preserves 0107 RPC signature).
-- Adds copy_attempt, screenshot_attempt, devtools_attempt, fullscreen_exit.
-- =============================================================================

-- 1. Expand online_exam_proctor_logs event_type constraint idempotently
do $$
begin
  if exists (
    select 1
    from pg_constraint
    where conname = 'online_exam_proctor_logs_event_type_check'
      and conrelid = 'public.online_exam_proctor_logs'::regclass
  ) then
    alter table public.online_exam_proctor_logs
      drop constraint online_exam_proctor_logs_event_type_check;
  end if;

  alter table public.online_exam_proctor_logs
    add constraint online_exam_proctor_logs_event_type_check
    check (event_type in (
      'tab_switch',
      'app_background',
      'window_blur',
      'page_leave',
      'copy_attempt',
      'screenshot_attempt',
      'devtools_attempt',
      'fullscreen_exit',
      'teacher_unlock',
      'teacher_note',
      'reconnect_resume'
    ));
end $$;

-- 2. Update report_online_exam_violation RPC (preserves exact 0107 signature)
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
    when p_event_type in (
      'tab_switch',
      'app_background',
      'window_blur',
      'page_leave',
      'copy_attempt',
      'screenshot_attempt',
      'devtools_attempt',
      'fullscreen_exit'
    ) then p_event_type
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
