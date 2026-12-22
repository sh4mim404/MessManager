-- Server-enforced read permissions for the legacy shared JSON state.
-- Additive, non-destructive: existing mess_state.data is not rewritten.
-- Clients must use the filtered read and permission-aware write RPCs below.

create or replace function public.mess_merge_permitted_array(
  old_rows jsonb,
  new_rows jsonb,
  add_permission text,
  edit_permission text,
  delete_permission text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  old_item jsonb;
  new_item jsonb;
  result_rows jsonb := '[]'::jsonb;
  row_id jsonb;
begin
  if jsonb_typeof(old_rows) is distinct from 'array'
     or jsonb_typeof(new_rows) is distinct from 'array' then
    raise exception 'তালিকার ডেটা সঠিক নয়';
  end if;

  if exists (
    select 1 from jsonb_array_elements(new_rows) e(value)
    where jsonb_typeof(e.value) is distinct from 'object'
       or not (e.value ? 'id')
       or jsonb_typeof(e.value -> 'id') not in ('number','string')
  ) or
  (select count(*) from jsonb_array_elements(new_rows)) <>
  (select count(distinct e.value -> 'id') from jsonb_array_elements(new_rows) e(value)) then
    raise exception 'তালিকার ID সঠিক বা স্বতন্ত্র নয়';
  end if;

  for old_item in select value from jsonb_array_elements(old_rows)
  loop
    row_id := old_item -> 'id';
    select value into new_item
    from jsonb_array_elements(new_rows)
    where value -> 'id' = row_id
    limit 1;

    if new_item is null then
      if public.mess_has_permission(delete_permission) then
        null;
      else
        raise exception 'এই তালিকা থেকে তথ্য মুছার অনুমতি নেই';
      end if;
    elsif new_item is distinct from old_item then
      if public.mess_has_permission(edit_permission) then
        result_rows := result_rows || jsonb_build_array(new_item);
      else
        raise exception 'এই তালিকার তথ্য সম্পাদনার অনুমতি নেই';
      end if;
    else
      result_rows := result_rows || jsonb_build_array(old_item);
    end if;
    new_item := null;
  end loop;

  for new_item in select value from jsonb_array_elements(new_rows)
  loop
    if not exists (
      select 1 from jsonb_array_elements(old_rows) e(value)
      where e.value -> 'id' = new_item -> 'id'
    ) then
      if public.mess_has_permission(add_permission) then
        result_rows := result_rows || jsonb_build_array(new_item);
      else
        raise exception 'এই তালিকায় নতুন তথ্য যোগ করার অনুমতি নেই';
      end if;
    end if;
  end loop;

  return result_rows;
end;
$$;

revoke all on function public.mess_merge_permitted_array(jsonb,jsonb,text,text,text) from public, anon, authenticated;

create or replace function public.mess_filter_permitted_history(history_rows jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  entry jsonb;
  filtered_entry jsonb;
  before_value jsonb;
  after_value jsonb;
  entry_type text;
  result_rows jsonb := '[]'::jsonb;
begin
  if public.mess_is_admin() or public.mess_has_permission('backup_export') then
    return coalesce(history_rows,'[]'::jsonb);
  end if;
  if jsonb_typeof(history_rows) is distinct from 'array' then return '[]'::jsonb; end if;

  for entry in select value from jsonb_array_elements(history_rows)
  loop
    entry_type := entry ->> 'type';
    if entry_type = 'সদস্য' and (
      public.mess_has_permission('members_view') or public.mess_has_permission('members_manage')
    ) then
      before_value := entry -> 'before';
      after_value := entry -> 'after';
      -- Removing a member can contain linked finance records in the history snapshot.
      if jsonb_typeof(before_value) = 'object' then
        before_value := before_value - 'deposits' - 'meals' - 'linkedExpenses';
      end if;
      if jsonb_typeof(after_value) = 'object' then
        after_value := after_value - 'deposits' - 'meals' - 'linkedExpenses';
      end if;
      filtered_entry := jsonb_set(
        jsonb_set(entry,'{before}',coalesce(before_value,'null'::jsonb),true),
        '{after}',coalesce(after_value,'null'::jsonb),true
      );
      result_rows := result_rows || jsonb_build_array(filtered_entry);
    elsif entry_type = 'মিল' and (
      public.mess_has_permission('meals_view') or public.mess_has_permission('meals_add')
      or public.mess_has_permission('meals_edit') or public.mess_has_permission('meals_delete')
    ) then
      result_rows := result_rows || jsonb_build_array(entry);
    elsif entry_type = 'জমা' and (
      public.mess_has_permission('deposits_view') or public.mess_has_permission('deposits_add')
      or public.mess_has_permission('deposits_edit') or public.mess_has_permission('deposits_delete')
    ) then
      result_rows := result_rows || jsonb_build_array(entry);
    elsif entry_type = 'খরচ' and (
      public.mess_has_permission('expenses_view') or public.mess_has_permission('expenses_add')
      or public.mess_has_permission('expenses_edit') or public.mess_has_permission('expenses_delete')
    ) then
      result_rows := result_rows || jsonb_build_array(entry);
    elsif entry_type in ('ব্যাকআপ','নিরাপত্তা কপি') and (
      public.mess_has_permission('backup_export') or public.mess_has_permission('backup_restore')
    ) then
      result_rows := result_rows || jsonb_build_array(entry);
    end if;
  end loop;
  return result_rows;
end;
$$;

revoke all on function public.mess_filter_permitted_history(jsonb) from public, anon, authenticated;

create or replace function public.mess_enforce_state_permissions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $trigger$
declare
  changed_key text;
  changed_any boolean := false;
  domain_changed boolean := false;
begin
  if not public.mess_is_active() then
    raise exception 'সক্রিয় সদস্য ছাড়া হিসাব পরিবর্তন করা যাবে না';
  end if;

  if new.id is distinct from old.id then
    raise exception 'মেস হিসাবের পরিচয় পরিবর্তন করা যাবে না';
  end if;

  if new.revision is distinct from old.revision + 1 then
    raise exception 'হিসাবের Revision সঠিক নয়; সর্বশেষ তথ্য Sync করুন';
  end if;

  if new.data is distinct from old.data then
    if jsonb_typeof(new.data) is distinct from 'object' then
      raise exception 'হিসাবের ডেটা সঠিক JSON Object হতে হবে';
    end if;

    if not (new.data ? 'members') or jsonb_typeof(new.data -> 'members') is distinct from 'array'
       or not (new.data ? 'meals') or jsonb_typeof(new.data -> 'meals') is distinct from 'array'
       or not (new.data ? 'deposits') or jsonb_typeof(new.data -> 'deposits') is distinct from 'array'
       or not (new.data ? 'expenses') or jsonb_typeof(new.data -> 'expenses') is distinct from 'array' then
      raise exception 'হিসাবের প্রয়োজনীয় তালিকার কাঠামো সঠিক নয়';
    end if;

    -- A user explicitly granted restore permission may replace the complete
    -- snapshot; all ordinary writes still require per-domain permissions.
    if not public.mess_is_admin() and public.mess_has_permission('backup_restore') then
      new.updated_at := now();
      return new;
    end if;

    for changed_key in
      select key
      from (
        select jsonb_object_keys(old.data) as key
        union
        select jsonb_object_keys(new.data) as key
      ) keys
      where old.data -> keys.key is distinct from new.data -> keys.key
    loop
      changed_any := true;

      case changed_key
        when 'members' then
          if exists (
            select 1 from jsonb_array_elements(new.data -> 'members') e(value)
            where jsonb_typeof(e.value) is distinct from 'object'
              or not (e.value ? 'id')
              or jsonb_typeof(e.value -> 'id') not in ('number','string')
          ) or
          (select count(*) from jsonb_array_elements(new.data -> 'members')) <>
          (select count(distinct e.value -> 'id') from jsonb_array_elements(new.data -> 'members') e(value)) then
            raise exception 'সদস্য তালিকার ID সঠিক বা স্বতন্ত্র নয়';
          end if;
          if not public.mess_has_permission('members_manage') then
            raise exception 'সদস্য পরিচালনার অনুমতি নেই';
          end if;
          domain_changed := true;
        when 'meals' then
          if not public.mess_json_array_change_allowed(old.data -> 'meals', new.data -> 'meals',
              'meals_add','meals_edit','meals_delete') then
            raise exception 'মিলের এই পরিবর্তনের অনুমতি নেই';
          end if;
          domain_changed := true;
        when 'deposits' then
          if not public.mess_json_array_change_allowed(old.data -> 'deposits', new.data -> 'deposits',
              'deposits_add','deposits_edit','deposits_delete') then
            raise exception 'জমার এই পরিবর্তনের অনুমতি নেই';
          end if;
          domain_changed := true;
        when 'expenses' then
          if not public.mess_json_array_change_allowed(old.data -> 'expenses', new.data -> 'expenses',
              'expenses_add','expenses_edit','expenses_delete') then
            raise exception 'খরচের এই পরিবর্তনের অনুমতি নেই';
          end if;
          domain_changed := true;
        when 'settings' then
          if jsonb_typeof(new.data -> 'settings') is distinct from 'object' then
            raise exception 'সেটিংসের কাঠামো সঠিক নয়';
          end if;
          if ((old.data -> 'settings') - 'lastBackupAt'::text) is distinct from
             ((new.data -> 'settings') - 'lastBackupAt'::text) then
            if not public.mess_has_permission('settings_manage') then
              raise exception 'সেটিংস পরিচালনার অনুমতি নেই';
            end if;
          elsif (old.data -> 'settings' -> 'lastBackupAt') is distinct from
                (new.data -> 'settings' -> 'lastBackupAt') then
            if not public.mess_has_permission('backup_export') then
              raise exception 'ব্যাকআপ নেওয়ার অনুমতি নেই';
            end if;
          end if;
        when 'month', 'preparerName' then
          if not public.mess_has_permission('settings_manage') then
            raise exception 'মেসের সময়কাল বা দায়িত্বপ্রাপ্ত ব্যক্তি পরিবর্তনের অনুমতি নেই';
          end if;
        when 'nextId', 'history' then
          -- These legacy metadata fields accompany a permitted domain change.
          -- A separate immutable audit table is required for tamper-proof history.
          null;
        else
          raise exception 'অজানা হিসাবের ক্ষেত্র পরিবর্তন করা যাবে না: %', changed_key;
      end case;
    end loop;

    if not changed_any then
      raise exception 'কোনো হিসাব পরিবর্তন পাওয়া যায়নি';
    end if;

    -- The shared JSON model stores audit/history and ID counters beside domain data.
    -- They may change only together with an authorized domain/settings change.
    if (old.data -> 'history' is distinct from new.data -> 'history'
        or old.data -> 'nextId' is distinct from new.data -> 'nextId')
       and not domain_changed
       and not public.mess_has_permission('settings_manage') then
      raise exception 'ইতিহাস বা ID কাউন্টার আলাদাভাবে পরিবর্তন করা যাবে না';
    end if;
  else
    raise exception 'কোনো হিসাব পরিবর্তন পাওয়া যায়নি';
  end if;

  new.updated_at := now();
  return new;
end;
$trigger$;
revoke all on function public.mess_enforce_state_permissions() from public, anon, authenticated;

create or replace function public.mess_get_dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $dash$
declare
  state_data jsonb;
  month_value text;
  summary jsonb;
begin
  if not public.mess_is_active() or not public.mess_has_permission('dashboard_view') then
    raise exception 'ড্যাশবোর্ড দেখার অনুমতি নেই';
  end if;

  select data into state_data from public.mess_state where id = 1;
  if state_data is null then raise exception 'অনলাইন হিসাব পাওয়া যায়নি'; end if;
  month_value := state_data ->> 'month';

  with
  dep as (
    select value from jsonb_array_elements(coalesce(state_data -> 'deposits','[]'::jsonb))
    where value ->> 'date' like month_value || '-%'
  ),
  exp as (
    select value from jsonb_array_elements(coalesce(state_data -> 'expenses','[]'::jsonb))
    where value ->> 'date' like month_value || '-%'
  ),
  ml as (
    select value from jsonb_array_elements(coalesce(state_data -> 'meals','[]'::jsonb))
    where value ->> 'date' like month_value || '-%'
  ),
  totals as (
    select
      coalesce((select sum((value ->> 'amount')::numeric) from dep),0) as deposit_cash,
      coalesce((select sum((value ->> 'amount')::numeric) from exp),0) as total_expense,
      coalesce((select sum((value ->> 'amount')::numeric) from exp where value ->> 'paidBy' is not null),0) as member_paid,
      coalesce((select sum((value ->> 'count')::numeric) from ml),0) as total_meals,
      coalesce((select sum((value ->> 'amount')::numeric) from exp
        where value ->> 'category' in ('বুয়ার বেতন','বাসা ভাড়া','গ্যাস বিল','বিদ্যুৎ বিল','পানি বিল')),0) as fixed_total
  ),
  member_rows as (
    select
      m.value,
      m.ordinality,
      coalesce((select sum((d.value ->> 'amount')::numeric) from dep d
        where d.value -> 'memberId' = m.value -> 'id'),0) as deposit_cash,
      coalesce((select sum((e.value ->> 'amount')::numeric) from exp e
        where e.value -> 'paidBy' = m.value -> 'id'),0) as expense_paid,
      coalesce((select sum((x.value ->> 'count')::numeric) from ml x
        where x.value -> 'memberId' = m.value -> 'id'),0) as meals
    from jsonb_array_elements(coalesce(state_data -> 'members','[]'::jsonb))
      with ordinality as m(value, ordinality)
  ),
  counts as (
    select count(*) as member_count,
      count(*) filter (where coalesce((value ->> 'active')::boolean,false)) as active_count
    from member_rows
  ),
  member_summary as (
    select jsonb_agg(jsonb_build_object(
      'id',m.value -> 'id',
      'name',m.value -> 'name',
      'active',coalesce((m.value ->> 'active')::boolean,false),
      'deposit',round(m.deposit_cash + m.expense_paid,2),
      'depositCash',round(m.deposit_cash,2),
      'expensePaid',round(m.expense_paid,2),
      'meals',m.meals,
      'mealCost',round(m.meals * case when t.total_meals > 0
        then (t.total_expense - t.fixed_total) / t.total_meals else 0 end,2),
      'fixedShare',round(case
        when (c.active_count > 0 and coalesce((m.value ->> 'active')::boolean,false))
          or c.active_count = 0
        then case when c.active_count > 0 then t.fixed_total / c.active_count
          when c.member_count > 0 then t.fixed_total / c.member_count else 0 end
        else 0 end,2),
      'balance',round(m.deposit_cash + m.expense_paid
        - m.meals * case when t.total_meals > 0
          then (t.total_expense - t.fixed_total) / t.total_meals else 0 end
        - case
          when (c.active_count > 0 and coalesce((m.value ->> 'active')::boolean,false))
            or c.active_count = 0
          then case when c.active_count > 0 then t.fixed_total / c.active_count
            when c.member_count > 0 then t.fixed_total / c.member_count else 0 end
          else 0 end,2)
    ) order by m.ordinality) as members
    from member_rows m cross join totals t cross join counts c
  )
  select jsonb_build_object(
    'month',month_value,
    'members',coalesce(ms.members,'[]'::jsonb),
    'deposits','[]'::jsonb,
    'expenses','[]'::jsonb,
    'meals','[]'::jsonb,
    'totalDeposit',round(t.deposit_cash + t.member_paid,2),
    'totalExpense',round(t.total_expense,2),
    'totalMeals',t.total_meals,
    'mealRate',case when t.total_meals > 0 then (t.total_expense - t.fixed_total) / t.total_meals else 0 end,
    'cashInHand',round(t.deposit_cash + t.member_paid - t.total_expense,2),
    'fixedTotal',round(t.fixed_total,2),
    'mealExpenseTotal',round(t.total_expense - t.fixed_total,2),
    'fixedSharePerMember',case when c.active_count > 0 then round(t.fixed_total / c.active_count,2)
      when c.member_count > 0 then round(t.fixed_total / c.member_count,2) else 0 end,
    'splitCount',case when c.active_count > 0 then c.active_count else c.member_count end
  ) into summary
  from totals t cross join counts c cross join member_summary ms;

  return summary;
end;
$dash$;

revoke all on function public.mess_get_dashboard_summary() from public, anon;
grant execute on function public.mess_get_dashboard_summary() to authenticated;

create or replace function public.mess_get_permitted_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  current_data jsonb;
  current_revision bigint;
  current_updated_at timestamptz;
  can_dashboard boolean := public.mess_has_permission('dashboard_view');
  can_members boolean := public.mess_has_permission('members_view') or public.mess_has_permission('members_manage');
  can_meals boolean := public.mess_has_permission('meals_view')
    or public.mess_has_permission('meals_add') or public.mess_has_permission('meals_edit')
    or public.mess_has_permission('meals_delete');
  can_deposits boolean := public.mess_has_permission('deposits_view')
    or public.mess_has_permission('deposits_add') or public.mess_has_permission('deposits_edit')
    or public.mess_has_permission('deposits_delete');
  can_expenses boolean := public.mess_has_permission('expenses_view')
    or public.mess_has_permission('expenses_add') or public.mess_has_permission('expenses_edit')
    or public.mess_has_permission('expenses_delete');
  can_settings boolean := public.mess_has_permission('settings_manage')
    or public.mess_has_permission('backup_export') or public.mess_has_permission('backup_restore');
  can_history boolean := public.mess_has_permission('reports_view') or public.mess_has_permission('backup_export');
  can_backup boolean := public.mess_has_permission('backup_export');
  can_reference_members boolean := public.mess_has_permission('meals_view') or public.mess_has_permission('meals_add')
    or public.mess_has_permission('meals_edit') or public.mess_has_permission('meals_delete')
    or public.mess_has_permission('deposits_view') or public.mess_has_permission('deposits_add')
    or public.mess_has_permission('deposits_edit') or public.mess_has_permission('deposits_delete')
    or public.mess_has_permission('expenses_view') or public.mess_has_permission('expenses_add')
    or public.mess_has_permission('expenses_edit') or public.mess_has_permission('expenses_delete');
begin
  if not public.mess_is_active() then
    raise exception 'সক্রিয় অ্যাকাউন্ট ছাড়া হিসাব দেখা যাবে না';
  end if;

  select data, revision, updated_at
    into current_data, current_revision, current_updated_at
  from public.mess_state where id = 1;

  if current_data is null then raise exception 'অনলাইন হিসাব পাওয়া যায়নি'; end if;

  return jsonb_build_object(
    'data', jsonb_build_object(
      'dashboard', case when can_dashboard then public.mess_get_dashboard_summary() else null end,
      'month', case when can_dashboard or can_backup or can_members or can_meals or can_deposits or can_expenses or can_history or public.mess_has_permission('settings_manage')
        then current_data -> 'month' else null end,
      'members', case
        when can_members or can_backup then coalesce(current_data -> 'members','[]'::jsonb)
        when can_reference_members then (
          select coalesce(jsonb_agg(jsonb_build_object(
            'id',m.value -> 'id','name',m.value -> 'name','active',m.value -> 'active'
          ) order by m.ordinality),'[]'::jsonb)
          from jsonb_array_elements(coalesce(current_data -> 'members','[]'::jsonb)) with ordinality as m(value,ordinality)
        )
        else '[]'::jsonb end,
      'meals', case when can_meals or can_backup then coalesce(current_data -> 'meals','[]'::jsonb) else '[]'::jsonb end,
      'deposits', case when can_deposits or can_backup then coalesce(current_data -> 'deposits','[]'::jsonb) else '[]'::jsonb end,
      'expenses', case when can_expenses or can_backup then coalesce(current_data -> 'expenses','[]'::jsonb) else '[]'::jsonb end,
      'preparerName', case when can_dashboard or can_backup or public.mess_has_permission('settings_manage')
        then current_data -> 'preparerName' else null end,
      'nextId', coalesce(current_data -> 'nextId','1'::jsonb),
      'history', case when can_history then public.mess_filter_permitted_history(coalesce(current_data -> 'history','[]'::jsonb)) else '[]'::jsonb end,
      'settings', case when can_settings then coalesce(current_data -> 'settings','{}'::jsonb) else '{}'::jsonb end
    ),
    'revision', current_revision,
    'updated_at', current_updated_at
  );
end;
$$;

create or replace function public.mess_push_permitted_state(
  p_data jsonb,
  p_expected_revision bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_data jsonb;
  new_data jsonb;
  current_revision bigint;
  current_updated_at timestamptz;
  domain_changed boolean := false;
  can_restore boolean := public.mess_has_permission('backup_restore');
  can_manage_settings boolean := public.mess_has_permission('settings_manage');
  can_export boolean := public.mess_has_permission('backup_export');
begin
  if not public.mess_is_active() then
    raise exception 'সক্রিয় সদস্য ছাড়া হিসাব পরিবর্তন করা যাবে না';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'হিসাবের ডেটা সঠিক JSON Object হতে হবে';
  end if;

  select data, revision, updated_at
    into old_data, current_revision, current_updated_at
  from public.mess_state where id = 1 for update;

  if old_data is null then raise exception 'অনলাইন হিসাব পাওয়া যায়নি'; end if;
  if current_revision <> p_expected_revision then
    raise exception using errcode = '40001',
      message = 'অন্য সদস্য ইতোমধ্যে হিসাব পরিবর্তন করেছেন। সর্বশেষ তথ্য Sync করুন';
  end if;

  if can_restore then
    new_data := p_data;
    domain_changed := true;
  else
    new_data := old_data;

    if public.mess_has_permission('members_manage') then
      if p_data ? 'members' then
        new_data := jsonb_set(new_data,'{members}',p_data -> 'members',true);
      end if;
    elsif (public.mess_has_permission('members_view') or can_export)
      and p_data ? 'members' and p_data -> 'members' is distinct from old_data -> 'members' then
      raise exception 'সদস্যের তথ্য পরিবর্তনের অনুমতি নেই';
    end if;

    if public.mess_has_permission('meals_add') or public.mess_has_permission('meals_edit')
       or public.mess_has_permission('meals_delete') then
      new_data := jsonb_set(new_data,'{meals}',
        public.mess_merge_permitted_array(old_data -> 'meals',coalesce(p_data -> 'meals','[]'::jsonb),
          'meals_add','meals_edit','meals_delete'),true);
    elsif (public.mess_has_permission('meals_view') or can_export)
      and p_data ? 'meals' and p_data -> 'meals' is distinct from old_data -> 'meals' then
      raise exception 'মিলের তথ্য পরিবর্তনের অনুমতি নেই';
    end if;

    if public.mess_has_permission('deposits_add') or public.mess_has_permission('deposits_edit')
       or public.mess_has_permission('deposits_delete') then
      new_data := jsonb_set(new_data,'{deposits}',
        public.mess_merge_permitted_array(old_data -> 'deposits',coalesce(p_data -> 'deposits','[]'::jsonb),
          'deposits_add','deposits_edit','deposits_delete'),true);
    elsif (public.mess_has_permission('deposits_view') or can_export)
      and p_data ? 'deposits' and p_data -> 'deposits' is distinct from old_data -> 'deposits' then
      raise exception 'জমার তথ্য পরিবর্তনের অনুমতি নেই';
    end if;

    if public.mess_has_permission('expenses_add') or public.mess_has_permission('expenses_edit')
       or public.mess_has_permission('expenses_delete') then
      new_data := jsonb_set(new_data,'{expenses}',
        public.mess_merge_permitted_array(old_data -> 'expenses',coalesce(p_data -> 'expenses','[]'::jsonb),
          'expenses_add','expenses_edit','expenses_delete'),true);
    elsif (public.mess_has_permission('expenses_view') or can_export)
      and p_data ? 'expenses' and p_data -> 'expenses' is distinct from old_data -> 'expenses' then
      raise exception 'খরচের তথ্য পরিবর্তনের অনুমতি নেই';
    end if;

    if can_manage_settings and jsonb_typeof(p_data -> 'settings') = 'object' then
      if can_export then
        new_data := jsonb_set(new_data,'{settings}',p_data -> 'settings',true);
      else
        new_data := jsonb_set(new_data,'{settings}',
          (p_data -> 'settings') || jsonb_build_object(
            'lastBackupAt',coalesce(old_data -> 'settings' -> 'lastBackupAt','null'::jsonb)
          ),true);
      end if;
    elsif can_export and jsonb_typeof(p_data -> 'settings') = 'object' then
      if (p_data -> 'settings' - 'lastBackupAt') is distinct from (old_data -> 'settings' - 'lastBackupAt') then
        raise exception 'সেটিংস পরিবর্তনের অনুমতি নেই';
      end if;
      new_data := jsonb_set(new_data,'{settings}',
        (old_data -> 'settings') || jsonb_build_object(
          'lastBackupAt',coalesce(p_data -> 'settings' -> 'lastBackupAt','null'::jsonb)
        ),true);
    end if;

    if can_manage_settings then
      if p_data ? 'month' then new_data := jsonb_set(new_data,'{month}',p_data -> 'month',true); end if;
      if p_data ? 'preparerName' then new_data := jsonb_set(new_data,'{preparerName}',p_data -> 'preparerName',true); end if;
    elsif (public.mess_has_permission('dashboard_view') and
      ((p_data -> 'month') is distinct from (old_data -> 'month')
       or (p_data -> 'preparerName') is distinct from (old_data -> 'preparerName'))) then
      raise exception 'মেসের সেটিংস পরিবর্তনের অনুমতি নেই';
    end if;

    if public.mess_has_permission('members_manage')
      or public.mess_has_permission('meals_add') or public.mess_has_permission('meals_edit') or public.mess_has_permission('meals_delete')
      or public.mess_has_permission('deposits_add') or public.mess_has_permission('deposits_edit') or public.mess_has_permission('deposits_delete')
      or public.mess_has_permission('expenses_add') or public.mess_has_permission('expenses_edit') or public.mess_has_permission('expenses_delete') then
      if p_data ? 'nextId' then
        new_data := jsonb_set(new_data,'{nextId}',
          to_jsonb(greatest(coalesce((old_data ->> 'nextId')::bigint,1),coalesce((p_data ->> 'nextId')::bigint,1))),true);
      end if;
    end if;

    if public.mess_is_admin() and can_manage_settings and public.mess_has_permission('reports_view') and p_data ? 'history' then
      new_data := jsonb_set(new_data,'{history}',p_data -> 'history',true);
    elsif public.mess_has_permission('reports_view') and p_data ? 'history'
      and p_data -> 'history' is distinct from old_data -> 'history' then
      raise exception 'কার্যক্রমের ইতিহাস পরিবর্তনের অনুমতি নেই';
    end if;
  end if;

  if new_data = old_data then
    return jsonb_build_object('revision',current_revision,'updated_at',current_updated_at);
  end if;

  if not (new_data ? 'members' and jsonb_typeof(new_data -> 'members') = 'array'
      and new_data ? 'meals' and jsonb_typeof(new_data -> 'meals') = 'array'
      and new_data ? 'deposits' and jsonb_typeof(new_data -> 'deposits') = 'array'
      and new_data ? 'expenses' and jsonb_typeof(new_data -> 'expenses') = 'array') then
    raise exception 'হিসাবের প্রয়োজনীয় তালিকার কাঠামো সঠিক নয়';
  end if;

  update public.mess_state
    set data = new_data, revision = current_revision + 1, updated_at = now()
  where id = 1
  returning revision, updated_at into current_revision, current_updated_at;

  return jsonb_build_object('revision',current_revision,'updated_at',current_updated_at);
end;
$$;

-- Remove direct row access. The SECURITY DEFINER RPCs are the only client data path.
drop policy if exists "active members read shared mess state" on public.mess_state;
drop policy if exists "admins update shared mess state" on public.mess_state;
drop policy if exists "active members update permitted mess state" on public.mess_state;
create policy "admins read raw mess state" on public.mess_state
for select to authenticated using (public.mess_is_admin());
revoke select, insert, update, delete on public.mess_state from anon, authenticated;

revoke all on function public.mess_get_permitted_state() from public, anon;
revoke all on function public.mess_push_permitted_state(jsonb,bigint) from public, anon;
grant execute on function public.mess_get_permitted_state() to authenticated;
grant execute on function public.mess_push_permitted_state(jsonb,bigint) to authenticated;

-- Realtime publishes only revision metadata, never the JSON state.
create table if not exists public.mess_state_events (
  id integer primary key check (id = 1),
  revision bigint not null,
  updated_at timestamptz not null default now()
);
insert into public.mess_state_events(id,revision,updated_at)
select 1,revision,updated_at from public.mess_state where id=1
on conflict(id) do update set revision=excluded.revision,updated_at=excluded.updated_at;
alter table public.mess_state_events enable row level security;
drop policy if exists "active members read mess state events" on public.mess_state_events;
create policy "active members read mess state events"
on public.mess_state_events for select to authenticated
using (public.mess_is_active());
revoke all on public.mess_state_events from anon, authenticated;
grant select on public.mess_state_events to authenticated;

create or replace function public.mess_publish_state_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.mess_state_events(id,revision,updated_at)
  values(1,new.revision,new.updated_at)
  on conflict(id) do update set revision=excluded.revision,updated_at=excluded.updated_at;
  return new;
end;
$$;

drop trigger if exists mess_publish_state_revision on public.mess_state;
create trigger mess_publish_state_revision
after update on public.mess_state
for each row execute function public.mess_publish_state_revision();

revoke all on function public.mess_publish_state_revision() from public, anon, authenticated;

do $$
begin
  alter publication supabase_realtime drop table public.mess_state;
exception
  when undefined_object then null;
  when undefined_table then null;
end;
$$;

do $$
begin
  alter publication supabase_realtime add table public.mess_state_events;
exception
  when duplicate_object then null;
  when undefined_object then raise notice 'supabase_realtime publication not found; enable Realtime for mess_state_events in Dashboard';
end;
$$;

comment on function public.mess_get_permitted_state() is
  'Returns only data domains granted by the authenticated user permissions.';
comment on function public.mess_push_permitted_state(jsonb,bigint) is
  'Applies only authorized data-domain changes and preserves all hidden/unpermitted rows.';
