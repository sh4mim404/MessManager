-- Enforce per-user write permissions for the existing shared JSON state.
-- Additive and non-destructive: no existing rows or user data are rewritten.
-- Read access remains shared among active mess members until the planned relational split.

create or replace function public.mess_json_array_change_allowed(
  old_rows jsonb,
  new_rows jsonb,
  add_permission text,
  edit_permission text,
  delete_permission text
)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  item jsonb;
  matching_item jsonb;
  row_id jsonb;
  change_found boolean := false;
begin
  if public.mess_is_admin() then return true; end if;

  if jsonb_typeof(old_rows) is distinct from 'array' or jsonb_typeof(new_rows) is distinct from 'array' then
    return false;
  end if;

  -- IDs must be present and unique so changes cannot be disguised as add/delete pairs.
  if exists (
    select 1 from jsonb_array_elements(new_rows) e(value)
    where jsonb_typeof(e.value) is distinct from 'object'
       or not (e.value ? 'id')
       or jsonb_typeof(e.value -> 'id') not in ('number','string')
  ) then
    return false;
  end if;

  if (select count(*) from jsonb_array_elements(new_rows)) <>
     (select count(distinct e.value -> 'id') from jsonb_array_elements(new_rows) e(value)) then
    return false;
  end if;

  for item in select value from jsonb_array_elements(new_rows)
  loop
    row_id := item -> 'id';
    select value into matching_item
      from jsonb_array_elements(old_rows)
      where value -> 'id' = row_id
      limit 1;

    if matching_item is null then
      if not public.mess_has_permission(add_permission) then return false; end if;
      change_found := true;
    elsif matching_item is distinct from item then
      if not public.mess_has_permission(edit_permission) then return false; end if;
      change_found := true;
    end if;
    matching_item := null;
  end loop;

  for item in select value from jsonb_array_elements(old_rows)
  loop
    row_id := item -> 'id';
    if not exists (
      select 1 from jsonb_array_elements(new_rows) e(value)
      where e.value -> 'id' = row_id
    ) then
      if not public.mess_has_permission(delete_permission) then return false; end if;
      change_found := true;
    end if;
  end loop;

  -- Reordering rows alone is not an authorized add/edit/delete operation.
  return change_found or old_rows = new_rows;
end;
$$;

revoke all on function public.mess_json_array_change_allowed(jsonb,jsonb,text,text,text) from public;

create or replace function public.mess_enforce_state_permissions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
          if (old.data -> 'settings' - 'lastBackupAt') is distinct from
             (new.data -> 'settings' - 'lastBackupAt') then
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
$$;

drop trigger if exists mess_enforce_state_permissions on public.mess_state;
create trigger mess_enforce_state_permissions
before update on public.mess_state
for each row execute function public.mess_enforce_state_permissions();

-- Active users may submit updates, but the trigger above authorizes every changed
-- top-level domain and every array add/edit/delete on the database server.
drop policy if exists "admins update shared mess state" on public.mess_state;
drop policy if exists "active members update permitted mess state" on public.mess_state;
create policy "active members update permitted mess state"
on public.mess_state for update to authenticated
using (public.mess_is_active())
with check (public.mess_is_active());

grant update on public.mess_state to authenticated;

comment on function public.mess_enforce_state_permissions() is
  'Enforces per-user write permissions for the legacy shared JSON state. Read access remains shared until relational migration.';
