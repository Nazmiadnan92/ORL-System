-- Staff PIN enrollment, approval-based recovery and complete operational backup.
begin;
set local lock_timeout='5s';
do $baseline$
declare item record;
begin
 for item in select * from (values
  ('public.orl_login(text,text)','dbdbd043d66409966c975b00a466b07f'),
  ('public.orl_save_user_v2(uuid,uuid,text,text,text,text,boolean,boolean)','69e10c696dddd529beef3caa5a58e555'),
  ('public.orl_list_users(uuid)','803e809f7d4a059791ae6d2eec519f1f'),
  ('public.orl_change_own_password(uuid,text,text)','4a18fd9f47bf3bbf8699d1536d69acba'),
  ('public.orl_complete_required_password_change(uuid,text)','3295c3a75441126666c706a1c15e751f'),
  ('public.orl_get_notifications(uuid)','573e6b0bd954dfc40575bc200953c765'),
  ('public.orl_ic_c1_export(uuid,text)','8f9c718d39b02fce2e5f46aaf081a4eb'),
  ('public.orl_ic_c1_import(uuid,text,jsonb)','7e1eb4c25cab7ab7d5be4d0e3d429c18'),
  ('public.orl_db_import_locked(uuid,text,jsonb)','c83f3d85b18acb001db9d43b8685ad77')
 ) as checked(signature,body_hash)
 loop
  if not exists(select 1 from pg_proc where oid=to_regprocedure(item.signature) and prosecdef
   and md5(replace(prosrc,chr(13),''))=item.body_hash) then
   raise exception '083: reviewed baseline differs: %',item.signature;
  end if;
 end loop;
end $baseline$;

alter table public.orl_users add column staff_pin_enabled boolean not null default false;
create table orl_private.credential_attempts(
 attempt_key text primary key, window_started timestamptz not null, attempts integer not null check(attempts>0)
);
create table orl_private.pin_reset_requests(
 user_id uuid primary key references public.orl_users(id) on delete cascade,
 id uuid not null unique default gen_random_uuid(),
 requested_at timestamptz not null default clock_timestamp(),
 user_version timestamptz not null,
 state text not null check(state in('PENDING','APPROVED','REJECTED','USED')),
 approved_by uuid, expires_at timestamptz, code_hash text
);
alter table orl_private.credential_attempts enable row level security;
alter table orl_private.pin_reset_requests enable row level security;
revoke all on orl_private.credential_attempts,orl_private.pin_reset_requests from public,anon,authenticated,service_role;

create function orl_private.staff_pin_valid(p_pin text)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(p_pin~'^[0-9]{6}$' and p_pin not in('123456','654321','012345','987654','112233','121212','123123','111111','000000','222222','333333','444444','555555','666666','777777','888888','999999'),false)
$$;
create function orl_private.allow_credential_attempt(p_key text,p_max integer,p_window interval)
returns boolean language plpgsql security definer set search_path='' as $$
declare n integer; at_time timestamptz:=clock_timestamp();
begin
 insert into orl_private.credential_attempts as a(attempt_key,window_started,attempts)
 values(p_key,at_time,1)
 on conflict(attempt_key) do update set
  attempts=case when a.window_started+p_window<=at_time then 1 else least(a.attempts+1,p_max+1) end,
  window_started=case when a.window_started+p_window<=at_time then at_time else a.window_started end
 returning attempts into n;
 return n<=p_max;
end $$;
revoke all on function orl_private.staff_pin_valid(text),orl_private.allow_credential_attempt(text,integer,interval) from public,anon,authenticated,service_role;

-- Keep login and all existing account RPC signatures stable for the deployed browser.
do $account$
declare item record; fn regprocedure; defs jsonb:='{}'; signature text; definition text;
begin
 for item in select * from (values
  ('public.orl_login(text,text)',
   $old$  v_token uuid := gen_random_uuid();$old$,
   $new$  v_token uuid := gen_random_uuid(); v_attempt_key text;$new$),
  ('public.orl_login(text,text)',
   $old$  limit 1;

  if not found or v_user.password_hash is distinct from crypt(p_password, v_user.password_hash) then
    return;
  end if;$old$,
   $new$  limit 1 for update;

  v_attempt_key:='login:'||coalesce(v_user.id::text,'unknown');
  if not orl_private.allow_credential_attempt(v_attempt_key,5,interval '15 minutes') then return; end if;
  if v_user.id is null or length(p_password)>1024
   or (v_user.role='STAFF' and v_user.staff_pin_enabled and p_password!~'^[0-9]{6}$')
   or v_user.password_hash is distinct from crypt(p_password,v_user.password_hash) then return; end if;
  delete from orl_private.credential_attempts a where a.attempt_key=v_attempt_key;
  if v_user.role='STAFF' and not v_user.staff_pin_enabled and not v_user.must_change_password then
   update public.orl_users set must_change_password=true where id=v_user.id returning * into v_user;
  end if;$new$),
  ('public.orl_list_users(uuid)',
   $old$      'must_change_password', u.must_change_password,$old$,
   $new$      'must_change_password', u.must_change_password,'staff_pin_enabled',u.staff_pin_enabled,$new$),
  ('public.orl_save_user_v2(uuid,uuid,text,text,text,text,boolean,boolean)',
   $old$  if p_id is null then
    if not v_has_password or char_length(p_password) < 6 then$old$,
   $new$  if p_role='STAFF' and v_has_password then
   if not orl_private.staff_pin_valid(p_password) then raise exception 'Choose a six-digit PIN that is not easily guessed.'; end if;
   p_require_password_change:=true;
  end if;
  if p_id is null then
    if not v_has_password or char_length(p_password) < 6 then$new$),
  ('public.orl_save_user_v2(uuid,uuid,text,text,text,text,boolean,boolean)',
   $old$      (username, password_hash, display_name, role, is_active, must_change_password)
    values
      (btrim(p_username), crypt(p_password, gen_salt('bf',12)), btrim(p_display_name), p_role,
       coalesce(p_active,true), coalesce(p_require_password_change,false))$old$,
   $new$      (username, password_hash, display_name, role, is_active, must_change_password,staff_pin_enabled)
    values
      (btrim(p_username), crypt(p_password, gen_salt('bf',12)), btrim(p_display_name), p_role,
       coalesce(p_active,true), coalesce(p_require_password_change,false),p_role='STAFF')$new$),
  ('public.orl_save_user_v2(uuid,uuid,text,text,text,text,boolean,boolean)',
   $old$    if v_has_password then
      if coalesce(p_require_password_change,false) then$old$,
   $new$    if v_user.role='ADMIN' and v_target.role='ADMIN'
     and (v_has_password or p_role is distinct from v_target.role or coalesce(p_require_password_change,false) is distinct from v_target.must_change_password) then
      raise exception 'Only Webmaster can reset an Admin account credential.';
    end if;
    if v_target.role is distinct from p_role and not v_has_password then
      raise exception 'Set a new credential when changing the account role.';
    end if;
    if p_role='STAFF' and not v_has_password then
      p_require_password_change:=v_target.must_change_password;
    end if;
    if v_has_password then
      if coalesce(p_require_password_change,false) then$new$),
  ('public.orl_save_user_v2(uuid,uuid,text,text,text,text,boolean,boolean)',
   $old$        must_change_password = coalesce(p_require_password_change,false),
        password_hash =$old$,
   $new$        must_change_password = coalesce(p_require_password_change,false),
        staff_pin_enabled=case when p_role='STAFF' then v_has_password or v_target.staff_pin_enabled else false end,
        password_hash =$new$),
  ('public.orl_change_own_password(uuid,text,text)',
   $old$  v_error := public.orl_password_policy_error(p_new_password);$old$,
   $new$  if u.role='STAFF' then
    v_error:=case when orl_private.staff_pin_valid(p_new_password) then null else 'Choose a six-digit PIN that is not easily guessed.' end;
  else v_error:=public.orl_password_policy_error(p_new_password); end if;$new$),
  ('public.orl_change_own_password(uuid,text,text)',
   $old$set password_hash=crypt(p_new_password,gen_salt('bf',12)),must_change_password=false,updated_at=now()$old$,
   $new$set password_hash=crypt(p_new_password,gen_salt('bf',12)),must_change_password=false,staff_pin_enabled=(u.role='STAFF'),updated_at=now()$new$),
  ('public.orl_complete_required_password_change(uuid,text)',
   $old$  v_error := public.orl_password_policy_error(p_new_password);$old$,
   $new$  if u.role='STAFF' then
    v_error:=case when orl_private.staff_pin_valid(p_new_password) then null else 'Choose a six-digit PIN that is not easily guessed.' end;
  else v_error:=public.orl_password_policy_error(p_new_password); end if;$new$),
  ('public.orl_complete_required_password_change(uuid,text)',
   $old$set password_hash=crypt(p_new_password,gen_salt('bf',12)),must_change_password=false,updated_at=now()$old$,
   $new$set password_hash=crypt(p_new_password,gen_salt('bf',12)),must_change_password=false,staff_pin_enabled=(u.role='STAFF'),updated_at=now()$new$),
  ('public.orl_get_notifications(uuid)',
   $old$'deletions',case when v_user.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_requests where deletion_status='PENDING') else 0 end);$old$,
   $new$'deletions',case when v_user.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_requests where deletion_status='PENDING') else 0 end,
     'pin_resets',case when v_user.role in('ADMIN','WEBMASTER') then (select count(*) from orl_private.pin_reset_requests pr join public.orl_users su on su.id=pr.user_id where pr.state='PENDING' and su.role='STAFF' and su.is_active and su.updated_at=pr.user_version and pr.requested_at>clock_timestamp()-interval '24 hours') else 0 end);$new$)
 ) as changes(signature,old_part,new_part) loop
  fn:=to_regprocedure(item.signature);
  definition:=coalesce(defs->>item.signature,replace(pg_get_functiondef(fn),chr(13),''));
  if (length(definition)-length(replace(definition,item.old_part,'')))/length(item.old_part)<>1 then
   raise exception '083: account patch differs: %',item.signature;
  end if;
  defs:=jsonb_set(defs,array[item.signature],to_jsonb(replace(definition,item.old_part,item.new_part)));
 end loop;
 for signature,definition in select * from jsonb_each_text(defs) loop execute definition; end loop;
end $account$;

create function public.orl_request_pin_reset(p_username text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u public.orl_users%rowtype; old orl_private.pin_reset_requests%rowtype;
begin
 select * into u from public.orl_users where lower(username)=lower(btrim(p_username)) and role='STAFF' and is_active limit 1 for update;
 if not orl_private.allow_credential_attempt('reset-request:'||coalesce(u.id::text,'unknown'),3,interval '15 minutes') then return true; end if;
 if u.id is null then return true;end if;
 select * into old from orl_private.pin_reset_requests where user_id=u.id for update;
 if found and old.user_version=u.updated_at and
  ((old.state='PENDING' and old.requested_at>clock_timestamp()-interval '24 hours')
   or (old.state='APPROVED' and old.expires_at>clock_timestamp())) then return true;end if;
 insert into orl_private.pin_reset_requests(user_id,id,user_version,state,requested_at)
 values(u.id,gen_random_uuid(),u.updated_at,'PENDING',clock_timestamp())
 on conflict(user_id) do update set id=excluded.id,user_version=excluded.user_version,state='PENDING',
 requested_at=excluded.requested_at,approved_by=null,expires_at=null,code_hash=null;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(null,'PIN reset request','SYSTEM','PIN_RESET_REQUESTED','USER',u.id::text,'PIN reset requested for Staff account');
 return true;
end $$;
create function public.orl_pin_reset_list(p_session_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.orl_users%rowtype;
begin
 actor:=public.orl_require_session(p_session_token);
 if actor.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',pr.id,'username',u.username,'display_name',u.display_name,'requested_at',pr.requested_at) order by pr.requested_at)
 from orl_private.pin_reset_requests pr join public.orl_users u on u.id=pr.user_id
 where pr.state='PENDING' and u.role='STAFF' and u.is_active and u.updated_at=pr.user_version and pr.requested_at>clock_timestamp()-interval '24 hours'),'[]'::jsonb);
end $$;
create function public.orl_review_pin_reset(p_session_token uuid,p_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.orl_users%rowtype; target public.orl_users%rowtype; r orl_private.pin_reset_requests%rowtype; code text; expiry timestamptz;
begin
 actor:=public.orl_require_session(p_session_token);
 if actor.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.' using errcode='42501';end if;
 if p_action is null or p_action not in('APPROVE','REJECT') then raise exception 'Invalid decision.';end if;
 select u.* into target from public.orl_users u join orl_private.pin_reset_requests pr on pr.user_id=u.id where pr.id=p_id for update of u;
 select * into r from orl_private.pin_reset_requests where id=p_id for update;
 if target.id is null or target.role<>'STAFF' or not target.is_active or r.id is null or r.state<>'PENDING'
  or r.user_version is distinct from target.updated_at or r.requested_at<=clock_timestamp()-interval '24 hours' then
  raise exception 'Reset request changed or expired. Refresh the list.';
 end if;
 if p_action='APPROVE' then
  code:=upper(encode(extensions.gen_random_bytes(6),'hex'));expiry:=clock_timestamp()+interval '15 minutes';
  update orl_private.pin_reset_requests set state='APPROVED',approved_by=actor.id,expires_at=expiry,
   code_hash=extensions.crypt(code,extensions.gen_salt('bf',12)) where id=p_id;
  delete from orl_private.credential_attempts where attempt_key='reset-code:'||target.id;
 else
  update orl_private.pin_reset_requests set state='REJECTED',approved_by=actor.id,expires_at=null,code_hash=null where id=p_id;
 end if;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(actor.id,actor.display_name,actor.role,'PIN_RESET_'||case when p_action='APPROVE' then 'APPROVED' else 'REJECTED' end,
 'USER',target.id::text,'Staff PIN reset '||lower(p_action));
 return jsonb_build_object('action',p_action,'code',code,'expires_at',expiry);
end $$;
create function public.orl_complete_pin_reset(p_username text,p_code text,p_new_pin text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u public.orl_users%rowtype; r orl_private.pin_reset_requests%rowtype;
begin
 select * into u from public.orl_users where lower(username)=lower(btrim(p_username)) and role='STAFF' and is_active limit 1 for update;
 if not orl_private.allow_credential_attempt('reset-code:'||coalesce(u.id::text,'unknown'),5,interval '15 minutes') then return false;end if;
 if u.id is null or not orl_private.staff_pin_valid(p_new_pin) or p_code is null or upper(btrim(p_code))!~'^[0-9A-F]{12}$' then return false;end if;
 select * into r from orl_private.pin_reset_requests where user_id=u.id for update;
 if not found or r.state<>'APPROVED' or r.expires_at is null or r.code_hash is null or r.expires_at<=clock_timestamp() or r.user_version is distinct from u.updated_at
  or r.code_hash is distinct from extensions.crypt(upper(btrim(p_code)),r.code_hash) then return false;end if;
 update public.orl_users set password_hash=extensions.crypt(p_new_pin,extensions.gen_salt('bf',12)),staff_pin_enabled=true,
  must_change_password=false,updated_at=clock_timestamp() where id=u.id;
 update orl_private.pin_reset_requests set state='USED',code_hash=null where user_id=u.id;
 delete from public.orl_sessions where user_id=u.id;
 delete from orl_private.credential_attempts where attempt_key in('login:'||u.id,'reset-code:'||u.id);
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(u.id,u.display_name,u.role,'PIN_RESET_COMPLETED','USER',u.id::text,'Staff PIN reset completed');
 return true;
end $$;
revoke all on function public.orl_request_pin_reset(text),public.orl_pin_reset_list(uuid),public.orl_review_pin_reset(uuid,uuid,text),public.orl_complete_pin_reset(text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.orl_request_pin_reset(text),public.orl_pin_reset_list(uuid),public.orl_review_pin_reset(uuid,uuid,text),public.orl_complete_pin_reset(text,text,text) to anon,authenticated;

-- Operational extensions to version 3. Earlier backups retain their supported format.
create function orl_private.operational_backup()
returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('operational_format','ORL_OPERATIONS_V1','operational_generation',g.generation,
 'ot_list_drafts',coalesce((select jsonb_agg(to_jsonb(d) order by d.session_id) from orl_private.ot_list_draft d where d.generation=g.generation),'[]'::jsonb),
 'clear_history',coalesce((select jsonb_agg(to_jsonb(h) order by h.id) from orl_private.ot_clear_history h where h.generation=g.generation),'[]'::jsonb),
 'booking_moves',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('status',coalesce(orl_private.booking_move_summary(m.id)->>'status',m.status)) order by m.id)
  from orl_private.booking_move_requests m),'[]'::jsonb))
 from orl_private.c1_restore_generation g where g.singleton
$$;
create function orl_private.validate_operational_backup(p_backup jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare section text; old_generation uuid; d orl_private.ot_list_draft%rowtype; h orl_private.ot_clear_history%rowtype; m orl_private.booking_move_requests%rowtype; item jsonb;
begin
 if not(p_backup ?| array['operational_format','operational_generation','ot_list_drafts','clear_history','booking_moves']) then return;end if;
 if p_backup->>'operational_format' is distinct from 'ORL_OPERATIONS_V1' then raise exception 'Invalid operational backup format.';end if;
 old_generation:=(p_backup->>'operational_generation')::uuid;
 if old_generation is null then raise exception 'Missing operational backup generation.';end if;
 foreach section in array array['ot_list_drafts','clear_history','booking_moves'] loop
  if jsonb_typeof(p_backup->section) is distinct from 'array' then raise exception 'Missing backup section: %',section;end if;
  if jsonb_array_length(p_backup->section)>20000 then raise exception 'Operational backup section too large: %',section;end if;
  if exists(select from jsonb_array_elements(p_backup->section) element where jsonb_typeof(element)<>'object') then raise exception 'Invalid backup section: %',section;end if;
 end loop;
 for item in select * from jsonb_array_elements(p_backup->'ot_list_drafts') loop
  d:=jsonb_populate_record(null::orl_private.ot_list_draft,item);
  if d.session_id is null or d.generation is distinct from old_generation or d.revision is null
   or d.revision not between 1 and 9007199254740991 or jsonb_typeof(d.content) is distinct from 'object'
   or jsonb_typeof(d.content->'cases') is distinct from 'object'
   or not exists(select from jsonb_array_elements(p_backup->'ot_sessions') s where s->>'id'=d.session_id::text) then
   raise exception 'Invalid saved OT List.';
  end if;
 end loop;
 for item in select * from jsonb_array_elements(p_backup->'clear_history') loop
  h:=jsonb_populate_record(null::orl_private.ot_clear_history,item);
  if h.id is null or h.generation is distinct from old_generation or h.request_id is null or h.slot_id is null
   or h.session_id is null or h.ot_date is null or h.slot_type not in('MAIN','SPECIAL') or h.slot_number is null
   or h.prior_request_status not in('SCHEDULED','CONFIRMED','APPROVED') or h.prior_slot_status not in('CONFIRMED','RESERVED')
   or h.cleared_at is null or h.cleared_by is null then raise exception 'Invalid clear history.';end if;
 end loop;
 for item in select * from jsonb_array_elements(p_backup->'booking_moves') loop
  m:=jsonb_populate_record(null::orl_private.booking_move_requests,item);
  if m.id is null or m.generation is null or m.request_id is null or m.from_slot_id is null
   or m.from_date is null or m.target_date is null or m.from_date=m.target_date
   or m.status not in('PENDING','APPROVED','REJECTED','INVALIDATED') or m.request_version is null
   or m.requested_by is null or m.requested_by_name is null or m.reason is null or length(m.reason) not between 1 and 2000
   or m.created_at is null or m.updated_at is null then raise exception 'Invalid booking move history.';end if;
 end loop;
end $$;
create function orl_private.restore_operational_backup(p_backup jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare old_generation uuid; new_generation uuid; d orl_private.ot_list_draft%rowtype; h orl_private.ot_clear_history%rowtype; m orl_private.booking_move_requests%rowtype; item jsonb; mapped uuid;
begin
 if not(p_backup ? 'operational_format') then return;end if;
 old_generation:=(p_backup->>'operational_generation')::uuid;
 select generation into new_generation from orl_private.c1_restore_generation where singleton;
 delete from orl_private.ot_list_draft; delete from orl_private.ot_clear_history; delete from orl_private.booking_move_requests;
 for item in select * from jsonb_array_elements(p_backup->'ot_list_drafts') loop
  d:=jsonb_populate_record(null::orl_private.ot_list_draft,item);
  d.generation:=new_generation;
  insert into orl_private.ot_list_draft select d.*;
 end loop;
 for item in select * from jsonb_array_elements(p_backup->'clear_history') loop
  h:=jsonb_populate_record(null::orl_private.ot_clear_history,item);
  h.generation:=new_generation;
  insert into orl_private.ot_clear_history select h.*;
 end loop;
 for item in select * from jsonb_array_elements(p_backup->'booking_moves') loop
  m:=jsonb_populate_record(null::orl_private.booking_move_requests,item);
  select u.id into mapped from public.orl_users u join jsonb_array_elements(p_backup->'users') bu
   on lower(bu->>'username')=lower(u.username) where bu->>'id'=m.requested_by::text;
  if m.status='PENDING' and (m.generation is distinct from old_generation or mapped is null
   or not exists(select 1 from public.orl_requests r join public.orl_ot_slots sl on sl.id=r.assigned_slot_id
    join public.orl_ot_sessions s on s.id=sl.session_id where r.id=m.request_id and r.updated_at=m.request_version
    and sl.id=m.from_slot_id and sl.request_id=r.id and sl.status in('CONFIRMED','RESERVED')
    and r.status in('SCHEDULED','CONFIRMED') and r.deletion_status='' and not r.ot_hold
    and s.status='ACTIVE' and s.ot_date=m.from_date)) then m.status:='INVALIDATED';end if;
  m.requested_by:=coalesce(mapped,m.requested_by);
  if m.reviewed_by is not null then
   select u.id into mapped from public.orl_users u join jsonb_array_elements(p_backup->'users') bu
    on lower(bu->>'username')=lower(u.username) where bu->>'id'=m.reviewed_by::text;
   m.reviewed_by:=coalesce(mapped,m.reviewed_by);
  end if;
  if m.generation=old_generation then m.generation:=new_generation;end if;
  insert into orl_private.booking_move_requests select m.*;
 end loop;
end $$;
revoke all on function orl_private.operational_backup(),orl_private.validate_operational_backup(jsonb),orl_private.restore_operational_backup(jsonb) from public,anon,authenticated,service_role;

do $backup$
declare item record; fn regprocedure; defs jsonb:='{}'; signature text; definition text;
begin
 for item in select * from (values
  ('public.orl_ic_c1_export(uuid,text)',
   $old$orl_private.c1_creation_receipts in share mode nowait;$old$,
   $new$orl_private.c1_creation_receipts,orl_private.ot_list_draft,orl_private.ot_clear_history,orl_private.booking_move_requests in share mode nowait;$new$),
  ('public.orl_ic_c1_export(uuid,text)',
   $old$'identities',identities,'creation_receipt_format','ORL_CREATE_RECEIPTS_V1','creation_receipts',receipts);$old$,
   $new$'identities',identities,'creation_receipt_format','ORL_CREATE_RECEIPTS_V1','creation_receipts',receipts)||orl_private.operational_backup();$new$),
  ('public.orl_ic_c1_import(uuid,text,jsonb)',
   $old$  lock table public.orl_users,public.orl_sessions,public.orl_settings,public.orl_holidays,public.orl_ot_sessions,$old$,
   $new$  perform orl_private.validate_operational_backup(p_backup);
  lock table public.orl_users,public.orl_sessions,public.orl_settings,public.orl_holidays,public.orl_ot_sessions,$new$),
  ('public.orl_ic_c1_import(uuid,text,jsonb)',
   $old$orl_private.c1_creation_receipts in access exclusive mode nowait;$old$,
   $new$orl_private.c1_creation_receipts,orl_private.ot_list_draft,orl_private.ot_clear_history,orl_private.booking_move_requests in access exclusive mode nowait;$new$),
  ('public.orl_ic_c1_import(uuid,text,jsonb)',
   $old$  update orl_private.c1_restore_generation set generation=gen_random_uuid() where singleton;$old$,
   $new$  update orl_private.c1_restore_generation set generation=gen_random_uuid() where singleton;
  perform orl_private.restore_operational_backup(p_backup);$new$)
 ) as changes(signature,old_part,new_part) loop
  fn:=to_regprocedure(item.signature);
  definition:=coalesce(defs->>item.signature,replace(pg_get_functiondef(fn),chr(13),''));
  if (length(definition)-length(replace(definition,item.old_part,'')))/length(item.old_part)<>1 then raise exception '083: backup patch differs: %',item.signature;end if;
  defs:=jsonb_set(defs,array[item.signature],to_jsonb(replace(definition,item.old_part,item.new_part)));
 end loop;
 for signature,definition in select * from jsonb_each_text(defs) loop execute definition;end loop;
end $backup$;
notify pgrst,'reload schema';
commit;
