create or replace function public.mess_capture_state_audit_log()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  collection_key text;
  record_type_value text;
  old_item jsonb;
  new_item jsonb;
  actor_id uuid := auth.uid();
  actor_role_value text;
  actor_name_value text;
begin
  if new.data is not distinct from old.data then return new; end if;
  select p.role, coalesce(nullif(p.name,''), p.email) into actor_role_value, actor_name_value
  from public.mess_profiles p where p.user_id = actor_id;
  foreach collection_key in array array['members','deposits','expenses','meals']
  loop
    record_type_value := case collection_key when 'members' then 'member' when 'deposits' then 'deposit'
      when 'expenses' then 'expense' else 'meal' end;
    for old_item in select e.value from jsonb_array_elements(coalesce(old.data -> collection_key, '[]'::jsonb)) e(value)
    loop
      select e.value into new_item from jsonb_array_elements(coalesce(new.data -> collection_key, '[]'::jsonb)) e(value)
      where e.value -> 'id' = old_item -> 'id' limit 1;
      if new_item is null then
        insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
        values(actor_id,actor_role_value,actor_name_value,'DELETE',record_type_value,old_item ->> 'id',old_item - 'photo',null,new.revision);
      elsif new_item is distinct from old_item then
        insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
        values(actor_id,actor_role_value,actor_name_value,'EDIT',record_type_value,old_item ->> 'id',old_item - 'photo',new_item - 'photo',new.revision);
      end if;
      new_item := null;
    end loop;
    for new_item in select e.value from jsonb_array_elements(coalesce(new.data -> collection_key, '[]'::jsonb)) e(value)
    loop
      if not exists(select 1 from jsonb_array_elements(coalesce(old.data -> collection_key, '[]'::jsonb)) e(value)
        where e.value -> 'id' = new_item -> 'id') then
        insert into public.mess_audit_log(actor_user_id,actor_role,actor_name,action,record_type,record_id,before_data,after_data,revision)
        values(actor_id,actor_role_value,actor_name_value,'ADD',record_type_value,new_item ->> 'id',null,new_item - 'photo',new.revision);
      end if;
    end loop;
  end loop;
  return new;
end;
$$;
revoke all on function public.mess_capture_state_audit_log() from public, anon, authenticated;
