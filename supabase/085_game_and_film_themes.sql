-- Expand saved personal colour choices.
-- Keep the existing session-based theme writer and audit behaviour.
begin;
set local lock_timeout='3s';
set local statement_timeout='30s';
alter table public.orl_users drop constraint orl_users_theme_check;
alter table public.orl_users add constraint orl_users_theme_check check (theme in ('TAUPE','RUBY','ROSE','PURPLE','OCEAN','CYBERPUNK','GTA6','BARBIE','LOTR','DUNE','TRON','MATRIX','INTERSTELLAR','HARRY_POTTER','MINECRAFT','GHOST_TSUSHIMA','GOD_OF_WAR','OPPENHEIMER','AVATAR'));

create or replace function public.orl_update_theme(p_session_token uuid,p_theme text)
returns text language plpgsql security definer set search_path=public,extensions as $$
declare u public.orl_users%rowtype; chosen text:=upper(trim(coalesce(p_theme,'')));
begin
  u:=public.orl_require_session(p_session_token);
  if chosen not in ('TAUPE','RUBY','ROSE','PURPLE','OCEAN','CYBERPUNK','GTA6','BARBIE','LOTR','DUNE','TRON','MATRIX','INTERSTELLAR','HARRY_POTTER','MINECRAFT','GHOST_TSUSHIMA','GOD_OF_WAR','OPPENHEIMER','AVATAR') then raise exception 'Invalid theme selection.'; end if;
  update public.orl_users set theme=chosen,updated_at=now() where id=u.id;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(u.id,u.display_name,u.role,'ACCOUNT_THEME_CHANGED','USER',u.id::text,'Theme changed to '||chosen);
  return chosen;
end $$;

commit;
