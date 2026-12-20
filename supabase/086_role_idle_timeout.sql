-- Enforce role-based inactivity at the existing session boundary.
-- Absolute expiry remains eight hours. Background reads do not renew activity.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $$
begin
  if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid='orl_private.c1_require_session_core(uuid)'::regprocedure) is distinct from '3656a21f5c094403a082defc99d9f608'
    or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid='public.orl_current_user(uuid)'::regprocedure) is distinct from '45f174234e3c46d8401845899ca9c8d8'
    or (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid='public.orl_complete_required_password_change(uuid,text)'::regprocedure) is distinct from '31d43d26ad3ed227e72a0f8b82844373' then
    raise exception '086 session baseline differs';
  end if;
end $$;

create function orl_private.role_idle_timeout(p_role text)
returns interval language sql immutable set search_path='' as $$
  select case p_role when 'STAFF' then interval '2 hours' when 'ADMIN' then interval '15 minutes' else interval '5 minutes' end
$$;
revoke all on function orl_private.role_idle_timeout(text) from public,anon,authenticated,service_role;

-- Old clients only updated last_seen_at on restore. Give currently valid
-- sessions one role-specific grace period from activation of the new policy.
update public.orl_sessions set last_seen_at=clock_timestamp() where expires_at>clock_timestamp();

-- Keep existing function bodies, owner, signature, grants and all other guards.
do $$
declare definition text; old_text text; new_text text;
begin
  definition:=replace(pg_get_functiondef('orl_private.c1_require_session_core(uuid)'::regprocedure),chr(13),'');
  old_text:=$old$    and s.expires_at > now()
    and u.is_active = true;$old$;
  new_text:=$new$    and s.expires_at > clock_timestamp()
    and s.last_seen_at > clock_timestamp()-orl_private.role_idle_timeout(u.role)
    and u.is_active = true;$new$;
  if position(old_text in definition)=0 then raise exception 'Session predicate missing';end if;
  execute replace(definition,old_text,new_text);

  definition:=replace(pg_get_functiondef('public.orl_current_user(uuid)'::regprocedure),chr(13),'');
  if position(old_text in definition)=0 then raise exception 'Current-user predicate missing';end if;
  definition:=replace(definition,old_text,new_text);
  old_text:=$old$
  update public.orl_sessions
  set last_seen_at = now()
  where token_hash = encode(digest(p_session_token::text, 'sha256'), 'hex')
    and expires_at > now();$old$;
  if position(old_text in definition)=0 then raise exception 'Current-user renewal predicate missing';end if;
  execute replace(definition,old_text,'');

  definition:=replace(pg_get_functiondef('public.orl_complete_required_password_change(uuid,text)'::regprocedure),chr(13),'');
  old_text:=$old$    and s.expires_at>now()
    and usr.is_active=true$old$;
  new_text:=$new$    and s.expires_at>clock_timestamp()
    and s.last_seen_at>clock_timestamp()-orl_private.role_idle_timeout(usr.role)
    and usr.is_active=true$new$;
  if position(old_text in definition)=0 then raise exception 'Required password predicate missing';end if;
  execute replace(definition,old_text,new_text);
end $$;

-- Only an explicit, authenticated activity request renews the idle timer.
-- A status request, reload, notification poll or expired token cannot renew it.
create function public.orl_session_activity(p_session_token uuid,p_touch boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_id uuid; v_role text; v_last timestamptz; v_absolute timestamptz;
  v_now timestamptz; v_deadline timestamptz; v_idle interval;
begin
  select s.id,u.role,s.last_seen_at,s.expires_at into v_id,v_role,v_last,v_absolute
  from public.orl_sessions s join public.orl_users u on u.id=s.user_id
  where s.token_hash=encode(extensions.digest(p_session_token::text,'sha256'),'hex') and u.is_active=true
  for update of s;
  if not found then return jsonb_build_object('active',false);end if;
  v_now:=clock_timestamp();
  v_idle:=orl_private.role_idle_timeout(v_role);
  v_deadline:=least(v_absolute,v_last+v_idle);
  if v_deadline<=v_now then
    delete from public.orl_sessions where id=v_id;
    return jsonb_build_object('active',false);
  end if;
  if p_touch is true then
    update public.orl_sessions set last_seen_at=v_now where id=v_id;
    v_deadline:=least(v_absolute,v_now+v_idle);
  end if;
  return jsonb_build_object('active',true,'remaining_ms',floor(extract(epoch from(v_deadline-v_now))*1000)::bigint);
end $$;
revoke all on function public.orl_session_activity(uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.orl_session_activity(uuid,boolean) to anon,authenticated;
notify pgrst,'reload schema';
commit;
