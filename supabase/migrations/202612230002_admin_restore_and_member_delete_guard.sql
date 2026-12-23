-- Admin-only member deletion and safe per-record restore support.
-- Restore is performed by an Admin through the existing state history snapshot.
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
  if new.id is distinct from old.id then raise exception 'মেস হিসাবের পরিচয় পরিবর্তন করা যাবে না'; end if;
  if new.revision is distinct from old.revision + 1 then raise exception 'হিসাবের Revision সঠিক নয়; সর্বশেষ তথ্য Sync করুন'; end if;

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
        when 'members','meals','deposits','expenses' then
          if changed_key = 'members' and not public.mess_is_admin()
             and exists (
               select 1 from jsonb_array_elements(old.data -> 'members') old_member(value)
               where not exists (
                 select 1 from jsonb_array_elements(new.data -> 'members') new_member(value)
                 where new_member.value -> 'id' = old_member.value -> 'id'
               )
             ) then
            raise exception 'সদস্য মুছে ফেলার অনুমতি শুধু Admin-এর আছে';
          end if;
          if not public.mess_owned_array_change_allowed(old.data -> changed_key,new.data -> changed_key) then
            raise exception 'শুধু নিজের তৈরি রেকর্ড পরিবর্তন বা মুছতে পারবেন; পুরোনো মালিকানাহীন রেকর্ড Admin-only';
          end if;
          domain_changed := true;
        when 'settings' then
          if jsonb_typeof(new.data -> 'settings') is distinct from 'object' then raise exception 'সেটিংসের কাঠামো সঠিক নয়'; end if;
          if ((old.data -> 'settings') - 'lastBackupAt'::text) is distinct from ((new.data -> 'settings') - 'lastBackupAt'::text) then
            if not public.mess_has_permission('settings_manage') then raise exception 'সেটিংস পরিচালনার অনুমতি নেই'; end if;
          elsif (old.data -> 'settings' -> 'lastBackupAt') is distinct from (new.data -> 'settings' -> 'lastBackupAt') then
            if not public.mess_has_permission('backup_export') then raise exception 'ব্যাকআপ নেওয়ার অনুমতি নেই'; end if;
          end if;
        when 'month','preparerName' then
          if not public.mess_has_permission('settings_manage') then raise exception 'মেসের সময়কাল বা দায়িত্বপ্রাপ্ত ব্যক্তি পরিবর্তনের অনুমতি নেই'; end if;
        when 'nextId','history' then null;
        else raise exception 'অজানা হিসাবের ক্ষেত্র পরিবর্তন করা যাবে না: %',changed_key;
      end case;
    end loop;

    if not changed_any then raise exception 'কোনো হিসাব পরিবর্তন পাওয়া যায়নি'; end if;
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

comment on function public.mess_enforce_state_permissions() is
  'Enforces record ownership and restricts member deletion to active Admin users; Admin history restore remains allowed.';
