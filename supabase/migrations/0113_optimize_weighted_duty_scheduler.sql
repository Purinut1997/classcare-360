-- Performance optimization for Weighted-Fair Duty Scheduler (generate_weighted_duty_range)
-- Fixes "canceling statement due to statement timeout" when generating full-term (150-200 day) duty schedules.
-- Strictly non-breaking: keeps exact function signature, return shape, RLS security invoker, and fairness order,
-- replacing O(N^2) RLS-evaluated correlated subqueries with in-transaction pg_temp incremental counters + bulk insert.

create or replace function public.generate_weighted_duty_range(
  target_workspace_id uuid,
  target_classroom_id uuid,
  target_start_date date,
  target_end_date date,
  target_scope text default 'custom',
  included_student_ids uuid[] default null,
  task_weight_overrides jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security invoker
set search_path = public
set statement_timeout = '30s'
as $$
declare
  day_rec record;
  task_row record;
  slot_no integer;
  picked uuid;
  generated_count integer := 0;
  school_day_count integer := 0;
  week_count integer := 0;
  eff_weight integer;
  avg_task_weight numeric := 1.0;
begin
  if not (
    public.is_superadmin()
    or (
      public.has_workspace_capability(target_workspace_id, 'duty.manage')
      and public.can_access_workspace_scope(target_workspace_id, target_classroom_id)
    )
  ) then
    raise exception 'not_allowed';
  end if;

  if target_scope not in ('day', 'month', 'term', 'custom') then
    raise exception 'invalid_scope';
  end if;

  if target_start_date is null or target_end_date is null or target_end_date < target_start_date then
    raise exception 'invalid_date_range';
  end if;

  if target_end_date - target_start_date > 200 then
    raise exception 'date_range_too_large';
  end if;

  if not exists (
    select 1
    from public.classrooms
    where id = target_classroom_id
      and workspace_id = target_workspace_id
  ) then
    raise exception 'classroom_not_found';
  end if;

  if included_student_ids is not null and coalesce(array_length(included_student_ids, 1), 0) = 0 then
    raise exception 'no_students_selected';
  end if;

  -- Preserve checked/completed records; replace only pending ('assigned') slots in range
  delete from public.duty_assignments
  where workspace_id = target_workspace_id
    and duty_date between target_start_date and target_end_date
    and status = 'assigned'
    and duty_task_id in (
      select id
      from public.duty_tasks
      where workspace_id = target_workspace_id
        and classroom_id = target_classroom_id
    );

  -- Clean up any prior pg_temp tables if invoked multiple times in the same session/transaction
  drop table if exists pg_temp._tmp_tasks;
  drop table if exists pg_temp._tmp_holidays;
  drop table if exists pg_temp._tmp_students;
  drop table if exists pg_temp._tmp_student_task_counts;
  drop table if exists pg_temp._tmp_student_dates;
  drop table if exists pg_temp._tmp_student_task_dates;
  drop table if exists pg_temp._tmp_slot_history;
  drop table if exists pg_temp._tmp_school_days;
  drop table if exists pg_temp._tmp_weeks;
  drop table if exists pg_temp._tmp_new_assignments;

  create temp table _tmp_tasks (
    id uuid primary key,
    name text not null,
    sort_order integer not null,
    slots_per_day integer not null,
    rotation_strategy text not null,
    active_weekdays integer[] not null,
    effective_weight integer not null
  ) on commit drop;

  insert into pg_temp._tmp_tasks (
    id, name, sort_order, slots_per_day, rotation_strategy, active_weekdays, effective_weight
  )
  select
    dt.id,
    dt.name,
    coalesce(dt.sort_order, 0),
    greatest(1, coalesce(dt.slots_per_day, 1)),
    dt.rotation_strategy,
    coalesce(dt.active_weekdays, array[1,2,3,4,5]::integer[]),
    greatest(
      1,
      least(
        5,
        coalesce(
          case when (task_weight_overrides ->> dt.id::text) ~ '^[1-5]$' then (task_weight_overrides ->> dt.id::text)::integer else null end,
          dt.workload_weight,
          1
        )
      )
    )
  from public.duty_tasks dt
  where dt.workspace_id = target_workspace_id
    and dt.classroom_id = target_classroom_id
    and dt.is_active
    and dt.rotation_strategy <> 'manual';

  select coalesce(
    sum(t.effective_weight::numeric * t.slots_per_day::numeric * greatest(1, coalesce(array_length(t.active_weekdays, 1), 5))::numeric)
    / nullif(sum(t.slots_per_day::numeric * greatest(1, coalesce(array_length(t.active_weekdays, 1), 5))::numeric), 0),
    1.0
  )
  into avg_task_weight
  from pg_temp._tmp_tasks t;

  create temp table _tmp_holidays (
    calendar_date date primary key
  ) on commit drop;

  insert into pg_temp._tmp_holidays (calendar_date)
  select distinct scd.calendar_date
  from public.school_calendar_days scd
  where scd.workspace_id = target_workspace_id
    and scd.calendar_date between target_start_date and target_end_date
    and scd.day_type in ('holiday', 'closed');

  create temp table _tmp_students (
    student_id uuid primary key,
    student_code text not null default '',
    range_count integer not null default 0,
    range_weight integer not null default 0,
    heavy_count integer not null default 0,
    prior_weight integer not null default 0
  ) on commit drop;

  insert into pg_temp._tmp_students (student_id, student_code)
  select s.id, coalesce(s.student_code, '')
  from public.students s
  where s.workspace_id = target_workspace_id
    and s.classroom_id = target_classroom_id
    and s.status = 'active'
    and (included_student_ids is null or s.id = any(included_student_ids));

  -- Pre-aggregate preserved assignments in [target_start_date, target_end_date] once
  with cur_agg as (
    select
      h.student_id,
      count(*)::integer as cnt,
      coalesce(sum(coalesce(t.effective_weight, greatest(1, least(5, coalesce(dt.workload_weight, 1))))), 0)::integer as wt,
      coalesce(sum(case when coalesce(t.effective_weight, greatest(1, least(5, coalesce(dt.workload_weight, 1)))) >= 3 then 1 else 0 end), 0)::integer as heavy_cnt
    from public.duty_assignments h
    join pg_temp._tmp_students st on st.student_id = h.student_id
    join public.duty_tasks dt on dt.id = h.duty_task_id
    left join pg_temp._tmp_tasks t on t.id = h.duty_task_id
    where h.workspace_id = target_workspace_id
      and h.duty_date between target_start_date and target_end_date
      and h.status <> 'excused'
    group by h.student_id
  )
  update pg_temp._tmp_students s
  set range_count = cur_agg.cnt,
      range_weight = cur_agg.wt,
      heavy_count = cur_agg.heavy_cnt
  from cur_agg
  where s.student_id = cur_agg.student_id;

  -- Pre-aggregate prior 30-day workload once
  with prior_agg as (
    select
      p.student_id,
      coalesce(sum(coalesce(t.effective_weight, greatest(1, least(5, coalesce(dt.workload_weight, 1))))), 0)::integer as wt
    from public.duty_assignments p
    join pg_temp._tmp_students st on st.student_id = p.student_id
    join public.duty_tasks dt on dt.id = p.duty_task_id
    left join pg_temp._tmp_tasks t on t.id = p.duty_task_id
    where p.workspace_id = target_workspace_id
      and p.duty_date between target_start_date - 30 and target_start_date - 1
      and p.status <> 'excused'
    group by p.student_id
  )
  update pg_temp._tmp_students s
  set prior_weight = prior_agg.wt
  from prior_agg
  where s.student_id = prior_agg.student_id;

  create temp table _tmp_student_task_counts (
    student_id uuid not null,
    duty_task_id uuid not null,
    same_task_count integer not null default 0,
    primary key (student_id, duty_task_id)
  ) on commit drop;

  insert into pg_temp._tmp_student_task_counts (student_id, duty_task_id, same_task_count)
  select
    h.student_id,
    h.duty_task_id,
    count(*)::integer
  from public.duty_assignments h
  join pg_temp._tmp_students st on st.student_id = h.student_id
  where h.workspace_id = target_workspace_id
    and h.duty_date between target_start_date and target_end_date
    and h.status <> 'excused'
  group by h.student_id, h.duty_task_id;

  create temp table _tmp_student_dates (
    student_id uuid not null,
    duty_date date not null,
    primary key (student_id, duty_date)
  ) on commit drop;

  insert into pg_temp._tmp_student_dates (student_id, duty_date)
  select distinct da.student_id, da.duty_date
  from public.duty_assignments da
  join pg_temp._tmp_students st on st.student_id = da.student_id
  where da.workspace_id = target_workspace_id
    and da.duty_date between target_start_date - 3 and target_end_date;

  create temp table _tmp_student_task_dates (
    student_id uuid not null,
    duty_task_id uuid not null,
    duty_date date not null,
    primary key (student_id, duty_task_id, duty_date)
  ) on commit drop;

  insert into pg_temp._tmp_student_task_dates (student_id, duty_task_id, duty_date)
  select distinct da.student_id, da.duty_task_id, da.duty_date
  from public.duty_assignments da
  join pg_temp._tmp_students st on st.student_id = da.student_id
  where da.workspace_id = target_workspace_id
    and da.duty_date between target_start_date - 3 and target_end_date;

  create temp table _tmp_slot_history (
    duty_task_id uuid not null,
    duty_date date not null,
    slot_number integer not null,
    student_id uuid not null,
    primary key (duty_task_id, duty_date, slot_number)
  ) on commit drop;

  insert into pg_temp._tmp_slot_history (duty_task_id, duty_date, slot_number, student_id)
  select da.duty_task_id, da.duty_date, da.slot_number, da.student_id
  from public.duty_assignments da
  join public.duty_tasks dt on dt.id = da.duty_task_id
  where da.workspace_id = target_workspace_id
    and dt.workspace_id = target_workspace_id
    and dt.classroom_id = target_classroom_id
    and da.duty_date between target_start_date - 7 and target_end_date
  on conflict (duty_task_id, duty_date, slot_number) do nothing;

  create temp table _tmp_school_days (
    duty_date date primary key,
    week_start date not null
  ) on commit drop;

  insert into pg_temp._tmp_school_days (duty_date, week_start)
  select
    d::date as duty_date,
    (d::date - (extract(isodow from d::date)::integer - 1)) as week_start
  from generate_series(target_start_date, target_end_date, '1 day'::interval) d
  where not exists (
    select 1 from pg_temp._tmp_holidays h where h.calendar_date = d::date
  )
  and exists (
    select 1 from pg_temp._tmp_tasks t where extract(isodow from d::date)::integer = any(t.active_weekdays)
  );

  create temp table _tmp_weeks (
    week_start date primary key,
    week_id uuid not null
  ) on commit drop;

  with upserted as (
    insert into public.duty_weeks (
      workspace_id,
      classroom_id,
      week_start,
      strategy,
      status,
      generated_by,
      published_at,
      metadata
    )
    select
      target_workspace_id,
      target_classroom_id,
      w.week_start,
      'balanced',
      'published',
      auth.uid(),
      now(),
      jsonb_build_object(
        'generation_scope', target_scope,
        'range_start', target_start_date,
        'range_end', target_end_date,
        'scheduler_version', 'weighted_fair_v2_opt'
      )
    from (select distinct week_start from pg_temp._tmp_school_days order by week_start asc) w
    on conflict (workspace_id, classroom_id, week_start) do update
      set strategy = 'balanced',
          status = 'published',
          generated_by = auth.uid(),
          published_at = now(),
          updated_at = now(),
          metadata = public.duty_weeks.metadata || excluded.metadata
    returning week_start, id
  )
  insert into pg_temp._tmp_weeks (week_start, week_id)
  select week_start, id from upserted;

  create temp table _tmp_new_assignments (
    duty_week_id uuid not null,
    duty_task_id uuid not null,
    duty_date date not null,
    student_id uuid not null,
    slot_number integer not null
  ) on commit drop;

  for day_rec in
    select sd.duty_date, w.week_id
    from pg_temp._tmp_school_days sd
    join pg_temp._tmp_weeks w on w.week_start = sd.week_start
    order by sd.duty_date asc
  loop
    school_day_count := school_day_count + 1;

    -- Assign heaviest tasks first (Longest Processing Time / LPT weighted-fair order)
    for task_row in
      select t.*
      from pg_temp._tmp_tasks t
      where extract(isodow from day_rec.duty_date)::integer = any(t.active_weekdays)
      order by t.effective_weight desc, t.sort_order asc, t.name asc
    loop
      eff_weight := task_row.effective_weight;

      for slot_no in 1..task_row.slots_per_day loop
        -- Preserve checked slots
        if exists (
          select 1
          from pg_temp._tmp_slot_history sh
          where sh.duty_task_id = task_row.id
            and sh.duty_date = day_rec.duty_date
            and sh.slot_number = slot_no
        ) then
          continue;
        end if;

        picked := null;

        if task_row.rotation_strategy = 'fixed' then
          select sh.student_id
          into picked
          from pg_temp._tmp_slot_history sh
          join pg_temp._tmp_students s on s.student_id = sh.student_id
          where sh.duty_task_id = task_row.id
            and sh.duty_date = day_rec.duty_date - 7
            and sh.slot_number = slot_no
            and not exists (
              select 1
              from pg_temp._tmp_student_dates sd
              where sd.student_id = sh.student_id
                and sd.duty_date = day_rec.duty_date
            )
          limit 1;
        end if;

        if picked is null then
          select s.student_id
          into picked
          from pg_temp._tmp_students s
          left join pg_temp._tmp_student_task_counts stc
            on stc.student_id = s.student_id
           and stc.duty_task_id = task_row.id
          order by
            (case when exists (
              select 1 from pg_temp._tmp_student_dates sd
              where sd.student_id = s.student_id and sd.duty_date = day_rec.duty_date
            ) then 1 else 0 end) asc,
            (case when task_row.rotation_strategy = 'random' then random() else 0 end),
            s.range_count asc,
            (case when eff_weight >= 3 and exists (
              select 1 from pg_temp._tmp_student_task_dates std
              where std.student_id = s.student_id
                and std.duty_task_id = task_row.id
                and std.duty_date between day_rec.duty_date - 2 and day_rec.duty_date - 1
            ) then 1 else 0 end) asc,
            (case when eff_weight >= 3 then s.heavy_count else 0 end) asc,
            coalesce(stc.same_task_count, 0) asc,
            abs((s.range_weight + eff_weight)::numeric - (s.range_count + 1)::numeric * avg_task_weight) asc,
            (case
              when exists (
                select 1 from pg_temp._tmp_student_task_dates std
                where std.student_id = s.student_id
                  and std.duty_task_id = task_row.id
                  and std.duty_date between day_rec.duty_date - 3 and day_rec.duty_date - 1
              ) then 2
              when exists (
                select 1 from pg_temp._tmp_student_dates sd
                where sd.student_id = s.student_id and sd.duty_date = day_rec.duty_date - 1
              ) then 1
              else 0
            end) asc,
            s.prior_weight asc,
            s.student_code asc,
            s.student_id asc
          limit 1;
        end if;

        if picked is not null then
          insert into pg_temp._tmp_new_assignments (
            duty_week_id, duty_task_id, duty_date, student_id, slot_number
          )
          values (
            day_rec.week_id, task_row.id, day_rec.duty_date, picked, slot_no
          );

          update pg_temp._tmp_students
          set range_count = range_count + 1,
              range_weight = range_weight + eff_weight,
              heavy_count = heavy_count + (case when eff_weight >= 3 then 1 else 0 end)
          where student_id = picked;

          insert into pg_temp._tmp_student_task_counts (student_id, duty_task_id, same_task_count)
          values (picked, task_row.id, 1)
          on conflict (student_id, duty_task_id) do update
            set same_task_count = pg_temp._tmp_student_task_counts.same_task_count + 1;

          insert into pg_temp._tmp_student_dates (student_id, duty_date)
          values (picked, day_rec.duty_date)
          on conflict (student_id, duty_date) do nothing;

          insert into pg_temp._tmp_student_task_dates (student_id, duty_task_id, duty_date)
          values (picked, task_row.id, day_rec.duty_date)
          on conflict (student_id, duty_task_id, duty_date) do nothing;

          insert into pg_temp._tmp_slot_history (duty_task_id, duty_date, slot_number, student_id)
          values (task_row.id, day_rec.duty_date, slot_no, picked)
          on conflict (duty_task_id, duty_date, slot_number) do nothing;

          generated_count := generated_count + 1;
        end if;
      end loop;
    end loop;
  end loop;

  insert into public.duty_assignments (
    workspace_id,
    duty_week_id,
    duty_task_id,
    duty_date,
    student_id,
    slot_number
  )
  select
    target_workspace_id,
    na.duty_week_id,
    na.duty_task_id,
    na.duty_date,
    na.student_id,
    na.slot_number
  from pg_temp._tmp_new_assignments na;

  select count(distinct week_start)
  into week_count
  from public.duty_weeks
  where workspace_id = target_workspace_id
    and classroom_id = target_classroom_id
    and week_start between target_start_date - 6 and target_end_date;

  return jsonb_build_object(
    'scope', target_scope,
    'start_date', target_start_date,
    'end_date', target_end_date,
    'school_days', school_day_count,
    'weeks', week_count,
    'assignments', generated_count
  );
end $$;

revoke all on function public.generate_weighted_duty_range(uuid, uuid, date, date, text, uuid[], jsonb) from public;
grant execute on function public.generate_weighted_duty_range(uuid, uuid, date, date, text, uuid[], jsonb) to authenticated;

notify pgrst, 'reload schema';
