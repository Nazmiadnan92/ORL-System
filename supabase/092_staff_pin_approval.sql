-- 092: bind staff PIN approval to the requesting tab. No human-readable reset code.
begin;
set local lock_timeout='5s';

-- Only patch the reviewed login body. Preserve inactive user, password, role and session checks.
do $patch$
declare
 body text:=replace(pg_get_functiondef('public.orl_login(text,text)'::regprocedure),chr(13),'');
begin
 if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid='public.orl_login(text,text)'::regprocedure)
      is distinct from '291ae03ba243a1aef2964a8ddee53ce4' then raise exception '092 login baseline differs'; end if;
 -- Use only the active account's stored role. Unknown users keep the same guard.
 if position($old$  if not orl_private.allow_credential_attempt(v_attempt_key,5,interval '15 minutes') then return; end if;$old$ in body)=0 then
  raise exception '092 login guard changed';
 end if;
 body:=replace(body, $old$  if not orl_private.allow_credential_attempt(v_attempt_key,5,interval '15 minutes') then return; end if;$old$,
 $new$  if v_user.role is distinct from 'STAFF' then
    if not orl_private.allow_credential_attempt(v_attempt_key,5,interval '15 minutes') then return; end if;
  end if;$new$);
 execute body;
end $patch$;

-- Do not silently convert a pending legacy request into a different browser's approval.
do $guard$
begin
 if exists(select 1 from orl_private.pin_reset_requests where
   (state='PENDING' and requested_at>clock_timestamp()-interval '24 hours')
   or (state='APPROVED' and expires_at>clock_timestamp())) then
  raise exception 'Finish active PIN resets before upgrading.';
 end if;
end $guard$;
revoke all on function public.orl_request_pin_reset(text),public.orl_complete_pin_reset(text,text,text)
 from public,anon,authenticated,service_role;
alter table orl_private.pin_reset_requests add column browser_hash text;
create unique index orl_pin_browser_hash on orl_private.pin_reset_requests(browser_hash) where browser_hash is not null;

-- The tab generates 32 random bytes. Only the digest is stored. A second tab
-- cannot replace a pending request or inherit a prior approval.
create function public.orl_begin_pin_reset(p_username text,p_browser text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u public.orl_users%rowtype; old orl_private.pin_reset_requests%rowtype;
begin
 if p_browser is null or p_browser!~'^[0-9a-f]{64}$' then return false;end if;
 select * into u from public.orl_users where lower(username)=lower(btrim(p_username)) and role='STAFF' and is_active limit 1 for update;
 if u.id is null then return true;end if;
 select * into old from orl_private.pin_reset_requests where user_id=u.id for update;
 if found and old.user_version=u.updated_at and
  ((old.state='PENDING' and old.requested_at>clock_timestamp()-interval '24 hours')
   or (old.state='APPROVED' and old.expires_at>clock_timestamp())) then return true;end if;
 if not orl_private.allow_credential_attempt('reset-request:'||coalesce(u.id::text,'unknown'),3,interval '15 minutes') then return true; end if;
 insert into orl_private.pin_reset_requests(user_id,id,user_version,state,requested_at,browser_hash)
 values(u.id,gen_random_uuid(),u.updated_at,'PENDING',clock_timestamp(),encode(extensions.digest(p_browser,'sha256'),'hex'))
 on conflict(user_id) do update set id=excluded.id,user_version=excluded.user_version,state='PENDING',
 requested_at=excluded.requested_at,approved_by=null,expires_at=null,code_hash=null,browser_hash=excluded.browser_hash;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(null,'PIN reset request','SYSTEM','PIN_RESET_REQUESTED','USER',u.id::text,'PIN reset requested for Staff account');
 return true;
end $$;

create or replace function public.orl_review_pin_reset(p_session_token uuid,p_id uuid,p_action text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare actor public.orl_users%rowtype; target public.orl_users%rowtype; r orl_private.pin_reset_requests%rowtype; expiry timestamptz;
begin
 actor:=public.orl_require_session(p_session_token);
 if actor.id is null or actor.role is null or actor.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.' using errcode='42501';end if;
 if p_action is null or p_action not in('APPROVE','REJECT') then raise exception 'Invalid decision.';end if;
 select u.* into target from public.orl_users u join orl_private.pin_reset_requests pr on pr.user_id=u.id where pr.id=p_id for update of u;
 select * into r from orl_private.pin_reset_requests where id=p_id for update;
 if target.id is null or target.role<>'STAFF' or not target.is_active or r.id is null or r.state<>'PENDING'
  or (p_action='APPROVE' and r.browser_hash is null)
  or r.user_version is distinct from target.updated_at or r.requested_at<=clock_timestamp()-interval '24 hours' then
  raise exception 'Reset request changed or expired. Refresh the list.';
 end if;
 if p_action='APPROVE' then
  expiry:=clock_timestamp()+interval '15 minutes';
  update orl_private.pin_reset_requests set state='APPROVED',approved_by=actor.id,expires_at=expiry where id=p_id;
 else
  update orl_private.pin_reset_requests set state='REJECTED',approved_by=actor.id,expires_at=null where id=p_id;
 end if;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(actor.id,actor.display_name,actor.role,'PIN_RESET_'||case when p_action='APPROVE' then 'APPROVED' else 'REJECTED' end,
 'USER',target.id::text,'Staff PIN reset '||lower(p_action));
 return jsonb_build_object('action',p_action,'expires_at',expiry);
end $$;

create function public.orl_pin_reset_status(p_browser text)
returns text language sql security definer set search_path='' as $$
 select coalesce((select case
   when r.state='APPROVED' and r.expires_at>clock_timestamp() then 'APPROVED'
   when r.state='REJECTED' then 'REJECTED'
   when r.state='PENDING' and r.requested_at>clock_timestamp()-interval '24 hours' then 'PENDING'
   else 'EXPIRED' end
 from orl_private.pin_reset_requests r join public.orl_users u on u.id=r.user_id
 where p_browser~'^[0-9a-f]{64}$' and r.browser_hash=encode(extensions.digest(p_browser,'sha256'),'hex')
 and u.role='STAFF' and u.is_active and r.user_version=u.updated_at),'UNAVAILABLE')
$$;

create function public.orl_finish_pin_reset(p_browser text,p_new_pin text)
returns boolean language plpgsql security definer set search_path='' as $$
declare u public.orl_users%rowtype; r orl_private.pin_reset_requests%rowtype; binding text;
begin
 if p_browser is null or p_browser!~'^[0-9a-f]{64}$' or not orl_private.staff_pin_valid(p_new_pin) then return false;end if;
 binding:=encode(extensions.digest(p_browser,'sha256'),'hex');
 select usr.* into u from public.orl_users usr join orl_private.pin_reset_requests pr on pr.user_id=usr.id
 where pr.browser_hash=binding and usr.is_active and usr.role='STAFF' for update of usr;
 if not found then return false;end if;
 select * into r from orl_private.pin_reset_requests where user_id=u.id for update;
 if not found or r.state<>'APPROVED' or r.browser_hash is distinct from binding or r.approved_by is null
   or r.expires_at is null or r.expires_at<=clock_timestamp() or r.user_version is distinct from u.updated_at then return false;end if;
 update public.orl_users set password_hash=extensions.crypt(p_new_pin,extensions.gen_salt('bf',12)),staff_pin_enabled=true,
  must_change_password=false,updated_at=clock_timestamp() where id=u.id;
 update orl_private.pin_reset_requests set state='USED',browser_hash=null where user_id=u.id;
 delete from public.orl_sessions where user_id=u.id;
 delete from orl_private.credential_attempts where attempt_key in('login:'||u.id,'reset-code:'||u.id);
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(u.id,u.display_name,u.role,'PIN_RESET_COMPLETED','USER',u.id::text,'Staff PIN reset completed');
 return true;
end $$;
revoke all on function public.orl_begin_pin_reset(text,text),public.orl_pin_reset_status(text),public.orl_finish_pin_reset(text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.orl_begin_pin_reset(text,text),public.orl_pin_reset_status(text),public.orl_finish_pin_reset(text,text) to anon,authenticated;
notify pgrst,'reload schema';
commit;
