-- =============================================================================
-- 20261216190000_rls_accessible_bases.sql
--
-- POURQUOI. Les politiques de lecture des deux plus grosses tables cliniques evaluaient le
-- controle d'acces LIGNE PAR LIGNE :
--   * `patient.p_select`   : has_base_access(base_id)
--   * `encounter.e_select` : has_base_access(base_of_patient(patient_id))
-- `has_base_access` est SECURITY DEFINER : PostgreSQL ne peut pas l'integrer a la requete,
-- il l'appelle donc pour chaque ligne lue (chaque appel relit profiles, base et base_access).
-- Le cout croit avec le nombre de dossiers : sur une base de 10 000 dossiers fictifs, le
-- simple effectif d'une liste (`count=exact`, demande a chaque page) prenait ~160 ms et le
-- compteur « A faire » du tableau de bord ~830 ms, presque tout en appels du controle.
--
-- CORRECTION. `accessible_base_ids()` renvoie UNE FOIS par requete l'ensemble des bases
-- pour lesquelles `has_base_access` est vrai ; les deux politiques testent l'appartenance a
-- cet ensemble (sous-plan hache, calcule une fois). La regle d'acces elle-meme ne change
-- pas : la fonction appelle `has_base_access` sur chaque base, avec les memes claims de
-- session (comptes mission, expiration, revocation, base supprimee).
-- Equivalence : has_base_access(x) est faux pour une base inexistante ou x nul ; ni l'une
-- ni l'autre n'apparait dans l'ensemble, et `null in (...)` n'est pas vrai.
--
-- ADDITIVE. Nouvelle fonction ; `alter policy` conserve le nom, la commande, les roles et
-- le caractere permissif des deux politiques. Les ecritures ne sont pas concernees.
-- Retour arriere :
--   alter policy p_select on public.patient using (public.has_base_access(base_id) and deleted_at is null);
--   alter policy e_select on public.encounter
--     using (public.has_base_access(public.base_of_patient(patient_id)) and deleted_at is null);
--   drop function public.accessible_base_ids();
-- =============================================================================

create function public.accessible_base_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select b.id from public.base b where public.has_base_access(b.id)
$$;

comment on function public.accessible_base_ids() is
  'Bases lisibles par l''appelant (has_base_access vrai), evaluees une fois par requete dans les politiques RLS.';

revoke all on function public.accessible_base_ids() from public, anon;
grant execute on function public.accessible_base_ids() to authenticated;

alter policy p_select on public.patient
  using (base_id in (select public.accessible_base_ids()) and deleted_at is null);

-- La rencontre n'a pas de base_id : la base reste lue par base_of_patient (SECURITY DEFINER,
-- donc aussi pour un dossier supprime logiquement, exactement comme avant) ; seul le controle
-- d'acces est sorti de la ligne.
alter policy e_select on public.encounter
  using (public.base_of_patient(patient_id) in (select public.accessible_base_ids()) and deleted_at is null);
