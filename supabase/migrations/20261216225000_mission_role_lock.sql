-- =============================================================================
-- 20261216210000_mission_role_lock.sql
--
-- POURQUOI. Un compte de mission (`saisisseur`) est cree par le proprietaire d'une base,
-- qui en connait le mot de passe (genere puis consultable via l'Edge Function
-- create-mission-account). Il est borne : une seule base, une echeance, une generation de
-- justificatifs. Jusqu'ici, `guard_profile_role` laissait un administrateur systeme
-- changer ce role depuis une session utilisateur (API REST : update de profiles). Passer
-- un compte de mission en `medecin` ou `curateur` donnait alors au proprietaire, qui
-- connait toujours le mot de passe, un second compte complet, sans base ni echeance.
-- L'ecran des roles (RoleAdmin) ne le propose plus ; le serveur le refuse desormais aussi.
--
-- CORRECTION. Depuis une session utilisateur (auth.uid() non nul), aucun changement de
-- role ne peut partir de `saisisseur` ni y mener. Un compte de mission s'arrete par sa
-- revocation (Edge Function, action « revoke »), qui ferme l'acces et les sessions.
-- Les chemins serveur (service_role, auth.uid() nul : creation de compte de mission,
-- reconcile_mission_profile) ne sont pas concernes ; la revocation des acces au
-- declassement est conservee a l'identique.
--
-- Retour arriere : recreer la fonction telle que definie dans
-- 20260729104500_mission_accounts.sql (section 6).
-- =============================================================================

create or replace function public.guard_profile_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_email text;
begin
  if auth.uid() is not null and new.global_role is distinct from old.global_role then
    if new.id = auth.uid() then
      raise exception 'Modification de son propre global_role non autorisee';
    end if;
    if not public.is_system_admin() then
      raise exception 'Modification de global_role non autorisee';
    end if;
    if old.global_role = 'saisisseur' or new.global_role = 'saisisseur' then
      raise exception 'Le role d''un compte de mission ne se modifie pas : revoquez le compte';
    end if;
  end if;

  if old.global_role in ('medecin','saisisseur') and new.global_role is distinct from old.global_role then
    update public.base_access
       set revoked_at = now()
     where user_id = new.id
       and revoked_at is null;

    select email into v_email from auth.users where id = new.id;
    if v_email is not null then
      update public.base_invitation
         set status = 'revoked'
       where status = 'pending'
         and lower(invited_email) = lower(v_email);
    end if;
  end if;

  return new;
end $$;
