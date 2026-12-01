-- =============================================================================
-- Migration 0102: OMR Exam Bank Scaling Parity & Online Exam Scaled Grading
-- =============================================================================
-- 1. Expand public.omr_exam_templates with additive, backward-compatible columns
--    so scaledMaxScore, subject source/code, score category, linked assessment,
--    bonus questions, multi-answer keys, and authored questions persist across
--    devices and school-shared templates.
-- 2. Enforce composite multi-tenant FK (assessment_id, workspace_id) -> score_assessments.
-- 3. Update submit_online_exam_attempt to grade from unrounded rawPoints and apply
--    scaledMaxScore once at the end with 2-decimal rounding (matching OMR Engine).
-- =============================================================================

alter table public.omr_exam_templates
  add column if not exists subject_code text,
  add column if not exists subject_source text,
  add column if not exists score_category text,
  add column if not exists scaled_max_score numeric(8,2),
  add column if not exists assessment_id uuid,
  add column if not exists bonus_questions jsonb not null default '{}'::jsonb,
  add column if not exists multi_answer_keys jsonb not null default '{}'::jsonb,
  add column if not exists questions jsonb not null default '[]'::jsonb,
  add column if not exists short_answer_strictness text not null default 'normal',
  add column if not exists post_submit_message text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'fk_omr_exam_assessment_composite'
  ) then
    alter table public.omr_exam_templates
      add constraint fk_omr_exam_assessment_composite
      foreign key (assessment_id, workspace_id)
      references public.score_assessments (id, workspace_id)
      on delete set null;
  end if;
end $$;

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
      greatest(0, coalesce(p_live_points, 0)),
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
      live_points = greatest(live_points, greatest(0, coalesce(p_live_points, 0))),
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
