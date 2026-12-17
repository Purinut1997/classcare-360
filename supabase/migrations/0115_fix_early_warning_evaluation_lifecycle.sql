-- 0115_fix_early_warning_evaluation_lifecycle.sql
-- Fix evaluate_early_warning_signals:
-- 1. Allow service_role (Edge Function scheduled cron) in addition to workspace teachers/superadmin.
-- 2. Use Asia/Bangkok local date consistently instead of UTC current_date.
-- 3. Automatically resolve stale, disabled-rule, inactive-student, or threshold-cleared open signals.
-- 4. Preserve user-acknowledged / dismissed statuses on re-evaluation and prevent division by zero.

create or replace function public.evaluate_early_warning_signals(target_workspace_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  run_id uuid;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  evaluated integer := 0;
  affected integer := 0;
  resolved_count integer := 0;
  n integer;
  absence_threshold numeric := null;
  absence_days integer := 7;
  score_threshold numeric := null;
  score_days integer := 30;
  behavior_threshold numeric := null;
  behavior_days integer := 30;
  savings_threshold numeric := null;
  savings_days integer := 7;
  today_rule boolean := false;
  visit_deadline date := null;
begin
  if not (
    coalesce(auth.role(), '') = 'service_role'
    or current_user in ('postgres', 'service_role')
    or public.is_superadmin()
    or public.has_workspace_role(target_workspace_id, array['teacher_owner', 'teacher_member'])
  ) then
    raise exception 'Not authorized';
  end if;

  insert into public.automation_runs (workspace_id, triggered_by)
  values (target_workspace_id, auth.uid())
  returning id into run_id;

  -- Close stale open signals from previous days or archived/inactive students.
  update public.early_warning_signals e
     set status = 'resolved'
   where e.workspace_id = target_workspace_id
     and e.status = 'open'
     and (
       e.evaluation_date < v_today
       or not exists (
         select 1
           from public.students st
          where st.id = e.student_id
            and st.workspace_id = target_workspace_id
            and st.status = 'active'
       )
     );
  get diagnostics n = row_count;
  resolved_count := resolved_count + n;

  select threshold, window_days
    into absence_threshold, absence_days
    from public.automation_rules
   where workspace_id = target_workspace_id
     and trigger_type = 'attendance_absence'
     and is_active
   limit 1;

  select threshold, window_days
    into score_threshold, score_days
    from public.automation_rules
   where workspace_id = target_workspace_id
     and trigger_type = 'low_score'
     and is_active
   limit 1;

  select threshold, window_days
    into behavior_threshold, behavior_days
    from public.automation_rules
   where workspace_id = target_workspace_id
     and trigger_type = 'negative_behavior'
     and is_active
   limit 1;

  select threshold, window_days
    into savings_threshold, savings_days
    from public.automation_rules
   where workspace_id = target_workspace_id
     and trigger_type = 'savings_anomaly'
     and is_active
   limit 1;

  select exists(
    select 1
      from public.automation_rules
     where workspace_id = target_workspace_id
       and trigger_type = 'attendance_today'
       and is_active
  ) into today_rule;

  select nullif(config->>'deadline', '')::date
    into visit_deadline
    from public.automation_rules
   where workspace_id = target_workspace_id
     and trigger_type = 'home_visit_incomplete'
     and is_active
   limit 1;

  -- 1. Attendance absence rule
  if absence_threshold is not null then
    with matched as (
      select ar.student_id, count(*)::int as total
        from public.attendance_records ar
        join public.attendance_sessions s
          on s.id = ar.session_id
         and s.workspace_id = target_workspace_id
        join public.students st
          on st.id = ar.student_id
         and st.workspace_id = target_workspace_id
         and st.status = 'active'
       where ar.workspace_id = target_workspace_id
         and ar.status = 'absent'
         and s.attendance_date >= v_today - (greatest(1, absence_days) - 1)
       group by ar.student_id
      having count(*)::int >= absence_threshold
    )
    insert into public.early_warning_signals (
      workspace_id, student_id, signal_type, severity, risk_score, reason, evidence, evaluation_date
    )
    select target_workspace_id,
           student_id,
           'attendance_absence',
           case when total >= absence_threshold * 2 then 'high' else 'medium' end,
           least(100, total * 20),
           format('ขาดเรียน %s ครั้งใน %s วัน (เกณฑ์ %s ครั้ง)', total, absence_days, absence_threshold),
           jsonb_build_object('absence_count', total, 'window_days', absence_days, 'threshold', absence_threshold),
           v_today
      from matched
    on conflict (workspace_id, student_id, signal_type, evaluation_date) do update
       set severity = excluded.severity,
           risk_score = excluded.risk_score,
           reason = excluded.reason,
           evidence = excluded.evidence,
           status = case
             when public.early_warning_signals.status in ('acknowledged', 'dismissed')
               then public.early_warning_signals.status
             else 'open'
           end;
    get diagnostics n = row_count;
    affected := affected + n;

    update public.early_warning_signals e
       set status = 'resolved'
     where e.workspace_id = target_workspace_id
       and e.signal_type = 'attendance_absence'
       and e.evaluation_date = v_today
       and e.status = 'open'
       and not exists (
         select 1
           from public.attendance_records ar
           join public.attendance_sessions s
             on s.id = ar.session_id
            and s.workspace_id = target_workspace_id
          where ar.workspace_id = target_workspace_id
            and ar.student_id = e.student_id
            and ar.status = 'absent'
            and s.attendance_date >= v_today - (greatest(1, absence_days) - 1)
          group by ar.student_id
         having count(*)::int >= absence_threshold
       );
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  else
    update public.early_warning_signals
       set status = 'resolved'
     where workspace_id = target_workspace_id
       and signal_type = 'attendance_absence'
       and status = 'open';
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  end if;

  -- 2. Low score rule
  if score_threshold is not null then
    with matched as (
      select se.student_id, round(avg((se.score / nullif(sa.max_score, 0)) * 100), 2) as rate
        from public.score_entries se
        join public.score_assessments sa
          on sa.id = se.assessment_id
         and sa.workspace_id = target_workspace_id
         and sa.status <> 'archived'
        join public.students st
          on st.id = se.student_id
         and st.workspace_id = target_workspace_id
         and st.status = 'active'
       where se.workspace_id = target_workspace_id
         and se.score is not null
         and sa.assessment_date >= v_today - (greatest(1, score_days) - 1)
       group by se.student_id
      having round(avg((se.score / nullif(sa.max_score, 0)) * 100), 2) < score_threshold
    )
    insert into public.early_warning_signals (
      workspace_id, student_id, signal_type, severity, risk_score, reason, evidence, evaluation_date
    )
    select target_workspace_id,
           student_id,
           'low_score',
           case when rate < score_threshold * 0.7 then 'high' else 'medium' end,
           least(100, greatest(0, 100 - rate)),
           format('คะแนนเฉลี่ย %s%% ใน %s วัน ต่ำกว่าเกณฑ์ %s%%', rate, score_days, score_threshold),
           jsonb_build_object('average_percent', rate, 'window_days', score_days, 'threshold_percent', score_threshold),
           v_today
      from matched
    on conflict (workspace_id, student_id, signal_type, evaluation_date) do update
       set severity = excluded.severity,
           risk_score = excluded.risk_score,
           reason = excluded.reason,
           evidence = excluded.evidence,
           status = case
             when public.early_warning_signals.status in ('acknowledged', 'dismissed')
               then public.early_warning_signals.status
             else 'open'
           end;
    get diagnostics n = row_count;
    affected := affected + n;

    update public.early_warning_signals e
       set status = 'resolved'
     where e.workspace_id = target_workspace_id
       and e.signal_type = 'low_score'
       and e.evaluation_date = v_today
       and e.status = 'open'
       and not exists (
         select 1
           from public.score_entries se
           join public.score_assessments sa
             on sa.id = se.assessment_id
            and sa.workspace_id = target_workspace_id
            and sa.status <> 'archived'
          where se.workspace_id = target_workspace_id
            and se.student_id = e.student_id
            and se.score is not null
            and sa.assessment_date >= v_today - (greatest(1, score_days) - 1)
          group by se.student_id
         having round(avg((se.score / nullif(sa.max_score, 0)) * 100), 2) < score_threshold
       );
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  else
    update public.early_warning_signals
       set status = 'resolved'
     where workspace_id = target_workspace_id
       and signal_type = 'low_score'
       and status = 'open';
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  end if;

  -- 3. Negative behavior rule
  if behavior_threshold is not null then
    with matched as (
      select br.student_id, sum(abs(br.points))::int as total
        from public.behavior_records br
        join public.students st
          on st.id = br.student_id
         and st.workspace_id = target_workspace_id
         and st.status = 'active'
       where br.workspace_id = target_workspace_id
         and br.tone in ('concern', 'discipline')
         and br.behavior_date >= v_today - (greatest(1, behavior_days) - 1)
       group by br.student_id
      having sum(abs(br.points))::int >= behavior_threshold
    )
    insert into public.early_warning_signals (
      workspace_id, student_id, signal_type, severity, risk_score, reason, evidence, evaluation_date
    )
    select target_workspace_id,
           student_id,
           'negative_behavior',
           case when total >= behavior_threshold * 2 then 'high' else 'medium' end,
           least(100, total * 8),
           format('พฤติกรรมที่ต้องติดตาม %s คะแนนใน %s วัน (เกณฑ์ %s)', total, behavior_days, behavior_threshold),
           jsonb_build_object('negative_points', total, 'window_days', behavior_days, 'threshold', behavior_threshold),
           v_today
      from matched
    on conflict (workspace_id, student_id, signal_type, evaluation_date) do update
       set severity = excluded.severity,
           risk_score = excluded.risk_score,
           reason = excluded.reason,
           evidence = excluded.evidence,
           status = case
             when public.early_warning_signals.status in ('acknowledged', 'dismissed')
               then public.early_warning_signals.status
             else 'open'
           end;
    get diagnostics n = row_count;
    affected := affected + n;

    update public.early_warning_signals e
       set status = 'resolved'
     where e.workspace_id = target_workspace_id
       and e.signal_type = 'negative_behavior'
       and e.evaluation_date = v_today
       and e.status = 'open'
       and not exists (
         select 1
           from public.behavior_records br
          where br.workspace_id = target_workspace_id
            and br.student_id = e.student_id
            and br.tone in ('concern', 'discipline')
            and br.behavior_date >= v_today - (greatest(1, behavior_days) - 1)
          group by br.student_id
         having sum(abs(br.points))::int >= behavior_threshold
       );
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  else
    update public.early_warning_signals
       set status = 'resolved'
     where workspace_id = target_workspace_id
       and signal_type = 'negative_behavior'
       and status = 'open';
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  end if;

  -- 4. Savings anomaly rule
  if savings_threshold is not null then
    with matched as (
      select sv.student_id, max(sv.amount) as amount
        from public.savings_transactions sv
        join public.students st
          on st.id = sv.student_id
         and st.workspace_id = target_workspace_id
         and st.status = 'active'
       where sv.workspace_id = target_workspace_id
         and sv.transaction_date >= v_today - (greatest(1, savings_days) - 1)
       group by sv.student_id
      having max(sv.amount) >= savings_threshold
    )
    insert into public.early_warning_signals (
      workspace_id, student_id, signal_type, severity, risk_score, reason, evidence, evaluation_date
    )
    select target_workspace_id,
           student_id,
           'savings_anomaly',
           'medium',
           case
             when nullif(savings_threshold, 0) is null then 100
             else least(100, (amount / nullif(savings_threshold, 0)) * 50)
           end,
           format('พบรายการเงินออม %s บาท สูงกว่าเกณฑ์ %s บาท', amount, savings_threshold),
           jsonb_build_object('amount', amount, 'threshold', savings_threshold, 'window_days', savings_days),
           v_today
      from matched
    on conflict (workspace_id, student_id, signal_type, evaluation_date) do update
       set risk_score = excluded.risk_score,
           reason = excluded.reason,
           evidence = excluded.evidence,
           status = case
             when public.early_warning_signals.status in ('acknowledged', 'dismissed')
               then public.early_warning_signals.status
             else 'open'
           end;
    get diagnostics n = row_count;
    affected := affected + n;

    update public.early_warning_signals e
       set status = 'resolved'
     where e.workspace_id = target_workspace_id
       and e.signal_type = 'savings_anomaly'
       and e.evaluation_date = v_today
       and e.status = 'open'
       and not exists (
         select 1
           from public.savings_transactions sv
          where sv.workspace_id = target_workspace_id
            and sv.student_id = e.student_id
            and sv.transaction_date >= v_today - (greatest(1, savings_days) - 1)
          group by sv.student_id
         having max(sv.amount) >= savings_threshold
       );
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  else
    update public.early_warning_signals
       set status = 'resolved'
     where workspace_id = target_workspace_id
       and signal_type = 'savings_anomaly'
       and status = 'open';
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  end if;

  -- 5. Home visit incomplete rule
  if visit_deadline is not null and v_today >= visit_deadline then
    with matched as (
      select s.id as student_id, coalesce(v.completion_percent, 0) as completion_percent
        from public.students s
        left join lateral (
          select completion_percent
            from public.student_home_visits
           where workspace_id = target_workspace_id
             and student_id = s.id
             and status <> 'archived'
           order by updated_at desc
           limit 1
        ) v on true
       where s.workspace_id = target_workspace_id
         and s.status = 'active'
         and coalesce(v.completion_percent, 0) < 100
    )
    insert into public.early_warning_signals (
      workspace_id, student_id, signal_type, severity, risk_score, reason, evidence, evaluation_date
    )
    select target_workspace_id,
           student_id,
           'home_visit_incomplete',
           'medium',
           greatest(0, 100 - completion_percent),
           format('แบบเยี่ยมบ้านครบ %s%% เมื่อถึงกำหนด %s', completion_percent, visit_deadline),
           jsonb_build_object('completion_percent', completion_percent, 'deadline', visit_deadline),
           v_today
      from matched
    on conflict (workspace_id, student_id, signal_type, evaluation_date) do update
       set risk_score = excluded.risk_score,
           reason = excluded.reason,
           evidence = excluded.evidence,
           status = case
             when public.early_warning_signals.status in ('acknowledged', 'dismissed')
               then public.early_warning_signals.status
             else 'open'
           end;
    get diagnostics n = row_count;
    affected := affected + n;

    update public.early_warning_signals e
       set status = 'resolved'
     where e.workspace_id = target_workspace_id
       and e.signal_type = 'home_visit_incomplete'
       and e.evaluation_date = v_today
       and e.status = 'open'
       and exists (
         select 1
           from public.student_home_visits hv
          where hv.workspace_id = target_workspace_id
            and hv.student_id = e.student_id
            and hv.status <> 'archived'
            and hv.completion_percent >= 100
       );
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  else
    update public.early_warning_signals
       set status = 'resolved'
     where workspace_id = target_workspace_id
       and signal_type = 'home_visit_incomplete'
       and status = 'open';
    get diagnostics n = row_count;
    resolved_count := resolved_count + n;
  end if;

  -- Open care cases only from enabled rules whose action_type is open_care_case.
  insert into public.student_care_cases (
    workspace_id, student_id, case_type, risk_level, status, summary, next_action, assigned_to, opened_by, metadata
  )
  select e.workspace_id,
         e.student_id,
         'attendance',
         'watch',
         'open',
         e.reason,
         'ครูตรวจสอบและติดต่อผู้ปกครอง',
         auth.uid(),
         auth.uid(),
         jsonb_build_object('source', 'automation', 'signal_id', e.id)
    from public.early_warning_signals e
    join public.automation_rules r
      on r.workspace_id = e.workspace_id
     and r.trigger_type = e.signal_type
     and r.action_type = 'open_care_case'
     and r.is_active
   where e.workspace_id = target_workspace_id
     and e.evaluation_date = v_today
     and e.status = 'open'
  on conflict do nothing;

  -- Today's absences become approval drafts, never automatic sends.
  if today_rule then
    insert into public.communication_approval_queue (
      workspace_id, student_id, recipient_profile_id, recipient_name, channels, title, body, reason,
      source_type, source_id, status, consent_snapshot, created_by
    )
    select target_workspace_id,
           s.id,
           g.profile_id,
           g.display_name,
           array['in_app']::text[],
           'แจ้งเวลาเรียน: ' || s.first_name || ' ' || s.last_name,
           s.first_name || ' ' || s.last_name || ' ขาดเรียนวันที่ ' || v_today,
           'ระบบเตรียมจากผลเช็กชื่อวันนี้ รอครูอนุมัติก่อนส่ง',
           'attendance_session',
           a.session_id,
           'pending',
           jsonb_build_object('consent_status', g.consent_status, 'relation', g.relation),
           auth.uid()
      from public.attendance_records a
      join public.attendance_sessions ats
        on ats.id = a.session_id
       and ats.workspace_id = target_workspace_id
      join public.students s
        on s.id = a.student_id
       and s.workspace_id = target_workspace_id
       and s.status = 'active'
      join public.student_guardians g
        on g.student_id = s.id
       and g.workspace_id = target_workspace_id
     where a.workspace_id = target_workspace_id
       and a.status = 'absent'
       and ats.attendance_date = v_today
       and g.consent_status = 'granted'
    on conflict do nothing;
  end if;

  select count(*)
    into evaluated
    from public.students
   where workspace_id = target_workspace_id
     and status = 'active';

  update public.automation_runs
     set status = 'completed',
         evaluated_count = evaluated,
         created_count = affected,
         result = jsonb_build_object('signals', affected, 'resolved', resolved_count),
         finished_at = now()
   where id = run_id;

  return jsonb_build_object(
    'run_id', run_id,
    'evaluated', evaluated,
    'signals', affected,
    'resolved', resolved_count
  );
exception when others then
  if run_id is not null then
    update public.automation_runs
       set status = 'failed',
           result = jsonb_build_object('error', sqlerrm),
           finished_at = now()
     where id = run_id;
  end if;
  raise;
end $$;

grant execute on function public.evaluate_early_warning_signals(uuid) to authenticated, service_role;

-- Safe one-time cleanup of existing stale open signals:
-- 1. Resolve open signals whose rule is currently disabled in that workspace.
update public.early_warning_signals e
   set status = 'resolved'
  from public.automation_rules r
 where r.workspace_id = e.workspace_id
   and r.trigger_type = e.signal_type
   and r.is_active = false
   and e.status = 'open';

-- 2. Resolve older open signals from previous days when a newer open signal exists for the same student & rule.
update public.early_warning_signals older
   set status = 'resolved'
  where older.status = 'open'
    and older.evaluation_date < (now() at time zone 'Asia/Bangkok')::date
    and exists (
      select 1
        from public.early_warning_signals newer
       where newer.workspace_id = older.workspace_id
         and newer.student_id = older.student_id
         and newer.signal_type = older.signal_type
         and newer.status = 'open'
         and newer.evaluation_date > older.evaluation_date
    );
