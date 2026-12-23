-- Enforce the Admin-managed permission matrix consistently in the browser,
-- permission-aware RPCs, and the database trigger.
-- Existing permission rows and mess data are preserved.

create or replace function public.mess_has_permission(permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not public.mess_is_active() then false
    when public.mess_is_admin() then true
    -- Restoring a complete snapshot is always Admin-only. The UI does not
    -- offer this as a grantable User permission.
    when permission_key = 'backup_restore' then false
    else coalesce((
      select p.permissions -> permission_key = 'true'::jsonb
      from public.mess_user_permissions p
      where p.user_id = (select auth.uid())
    ), false)
  end;
$$;

revoke all on function public.mess_has_permission(text) from public, anon, authenticated;

create or replace function public.mess_authorized_owned_array_change_allowed(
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
set search_path = ''
as $$
declare
  old_item jsonb;
  new_item jsonb;
  row_id jsonb;
  owner_id text := (select auth.uid())::text;
begin
  if public.mess_is_admin() then return true; end if;
  if not public.mess_is_active()
     or jsonb_typeof(old_rows) is distinct from 'array'
     or jsonb_typeof(new_rows) is distinct from 'array' then
    return false;
  end if;

  if exists (
    select 1 from jsonb_array_elements(new_rows) e(value)
    where jsonb_typeof(e.value) is distinct from 'object'
       or not (e.value ? 'id')
       or jsonb_typeof(e.value -> 'id') not in ('number','string')
  ) or (select count(*) from jsonb_array_elements(new_rows)) <>
       (select count(distinct e.value -> 'id') from jsonb_array_elements(new_rows) e(value)) then
    return false;
  end if;

  for old_item in select value from jsonb_array_elements(old_rows)
  loop
    row_id := old_item -> 'id';
    select value into new_item from jsonb_array_elements(new_rows)
      where value -> 'id' = row_id limit 1;

    if new_item is null then
      if old_item ->> 'ownerUserId' is distinct from owner_id
         or not public.mess_has_permission(delete_permission) then
        return false;
      end if;
    elsif new_item is distinct from old_item then
      if old_item ->> 'ownerUserId' is distinct from owner_id
         or new_item ->> 'ownerUserId' is distinct from owner_id
         or not public.mess_has_permission(edit_permission) then
        return false;
      end if;
    end if;
    new_item := null;
  end loop;

  for new_item in select value from jsonb_array_elements(new_rows)
  loop
    if not exists (
      select 1 from jsonb_array_elements(old_rows) e(value)
      where e.value -> 'id' = new_item -> 'id'
    ) and (
      new_item ->> 'ownerUserId' is distinct from owner_id
      or not public.mess_has_permission(add_permission)
    ) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;

revoke all on function public.mess_authorized_owned_array_change_allowed(jsonb,jsonb,text,text,text)
  from public, anon, authenticated;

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
    if jsonb_typeof(new.data) is distinct from 'object'
       or jsonb_typeof(new.data -> 'members') is distinct from 'array'
       or jsonb_typeof(new.data -> 'meals') is distinct from 'array'
       or jsonb_typeof(new.data -> 'deposits') is distinct from 'array'
       or jsonb_typeof(new.data -> 'expenses') is distinct from 'array' then
      raise exception 'হিসাবের প্রয়োজনীয় তালিকার কাঠামো সঠিক নয়';
    end if;

    for changed_key in
      select key from (
        select jsonb_object_keys(old.data) as key
        union select jsonb_object_keys(new.data) as key
      ) keys where old.data -> keys.key is distinct from new.data -> keys.key
    loop
      changed_any := true;
      case changed_key
        when 'members' then
          if not public.mess_is_admin() and exists (
            select 1 from jsonb_array_elements(old.data -> 'members') old_member(value)
            where not exists (
              select 1 from jsonb_array_elements(new.data -> 'members') new_member(value)
              where new_member.value -> 'id' = old_member.value -> 'id'
            )
          ) then
            raise exception 'সদস্য মুছে ফেলার অনুমতি শুধু Admin-এর আছে';
          end if;
          if not public.mess_authorized_owned_array_change_allowed(
            old.data -> 'members',new.data -> 'members',
            'members_manage','members_manage','members_manage'
          ) then
            raise exception 'সদস্য পরিচালনার অনুমতি নেই অথবা নিজের তৈরি সদস্য নয়';
          end if;
          domain_changed := true;
        when 'meals' then
          if not public.mess_authorized_owned_array_change_allowed(
            old.data -> 'meals',new.data -> 'meals',
            'meals_add','meals_edit','meals_delete'
          ) then
            raise exception 'মিলের এই পরিবর্তনের অনুমতি নেই অথবা রেকর্ডটি নিজের নয়';
          end if;
          domain_changed := true;
        when 'deposits' then
          if not public.mess_authorized_owned_array_change_allowed(
            old.data -> 'deposits',new.data -> 'deposits',
            'deposits_add','deposits_edit','deposits_delete'
          ) then
            raise exception 'জমার এই পরিবর্তনের অনুমতি নেই অথবা রেকর্ডটি নিজের নয়';
          end if;
          domain_changed := true;
        when 'expenses' then
          if not public.mess_authorized_owned_array_change_allowed(
            old.data -> 'expenses',new.data -> 'expenses',
            'expenses_add','expenses_edit','expenses_delete'
          ) then
            raise exception 'খরচের এই পরিবর্তনের অনুমতি নেই অথবা রেকর্ডটি নিজের নয়';
          end if;
          domain_changed := true;
        when 'settings' then
          if jsonb_typeof(new.data -> 'settings') is distinct from 'object' then
            raise exception 'সেটিংসের কাঠামো সঠিক নয়';
          end if;
          if ((old.data -> 'settings') - 'lastBackupAt'::text) is distinct from ((new.data -> 'settings') - 'lastBackupAt'::text) then
            if not public.mess_has_permission('settings_manage') then
              raise exception 'সেটিংস পরিচালনার অনুমতি নেই';
            end if;
          elsif (old.data -> 'settings' -> 'lastBackupAt') is distinct from (new.data -> 'settings' -> 'lastBackupAt') then
            if not public.mess_has_permission('backup_export') then
              raise exception 'ব্যাকআপ নেওয়ার অনুমতি নেই';
            end if;
          end if;
        when 'month','preparerName' then
          if not public.mess_has_permission('settings_manage') then
            raise exception 'মেসের সময়কাল বা দায়িত্বপ্রাপ্ত ব্যক্তি পরিবর্তনের অনুমতি নেই';
          end if;
        when 'nextId','history' then
          null;
        else
          raise exception 'অজানা হিসাবের ক্ষেত্র পরিবর্তন করা যাবে না: %',changed_key;
      end case;
    end loop;

    if not changed_any then
      raise exception 'কোনো হিসাব পরিবর্তন পাওয়া যায়নি';
    end if;
    if (old.data -> 'history' is distinct from new.data -> 'history'
        or old.data -> 'nextId' is distinct from new.data -> 'nextId')
       and not domain_changed and not public.mess_has_permission('settings_manage') then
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

comment on function public.mess_has_permission(text) is
  'Active Admin has all permissions; active Users require explicit true flags. Backup restore remains Admin-only.';
comment on function public.mess_authorized_owned_array_change_allowed(jsonb,jsonb,text,text,text) is
  'Checks explicit operation permission and ownerUserId for every add, edit, and delete in a JSON array.';
