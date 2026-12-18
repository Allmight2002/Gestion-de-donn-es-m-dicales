-- =============================================================================
-- 20261218010000_template_rls_version_sets.sql
--
-- POURQUOI. Les politiques des variables, sections et regles d'un formulaire
-- (`template_field`, `template_section`, `validation_rule`) evaluaient le controle d'acces
-- LIGNE PAR LIGNE :
--   * `*_read`  : can_read_template(template_of_version(template_version_id))
--   * `*_write` : owns_template(template_of_version(template_version_id)), politique FOR ALL
--     donc aussi evaluee a la lecture, et en premier.
-- Ces fonctions sont SECURITY DEFINER : PostgreSQL les appelle pour chaque ligne. Lire un
-- formulaire de 420 variables en tant qu'utilisateur coutait ~8 ms de controle (0,9 ms sans
-- RLS) ; le contexte de completude (`completion_version_context`, lu par la file
-- « A completer », le compteur « A faire » et l'export) passait ~15 ms dans ces controles.
--
-- CORRECTION. Deux fonctions rendent UNE FOIS par requete l'ensemble des versions
-- concernees ; les politiques testent l'appartenance a cet ensemble (sous-plan hache) :
--   * readable_template_version_ids() : versions dont le gabarit verifie can_read_template ;
--   * owned_template_version_ids()    : versions dont le gabarit verifie owns_template.
-- Les deux reprennent les conditions de can_read_template et owns_template en forme
-- ensembliste, en rappelant les memes fonctions pour les roles et l'acces aux bases
-- (is_system_admin, is_curation_staff, accessible_base_ids -> has_base_access) : comptes
-- mission, expiration, revocation et base supprimee restent traites au meme endroit.
-- Le cout ne depend plus du nombre de lignes lues, ni du nombre de versions (pas d'appel par
-- version : 1 000 versions -> ~1 ms).
--
-- EQUIVALENCE (test/template-rls-version-sets.test.ts, pour chaque compte de la graine et
-- des cas limites) : memes versions que can_read_template / owns_template sur chaque
-- version, memes lignes visibles et modifiables. template_version_id est NOT NULL et
-- reference template_version ; `null in (...)` n'est pas vrai, comme can_read_template(null)
-- hors administrateur et curateur, qui voient tout dans les deux formes.
-- ATTENTION : si can_read_template ou owns_template changent, ces deux fonctions doivent
-- changer avec elles (le test d'equivalence echoue sinon).
--
-- ADDITIVE. Deux nouvelles fonctions ; `alter policy` ne change que la clause USING (nom,
-- commande, roles, caractere permissif et WITH CHECK des ecritures inchanges).
-- Retour arriere :
--   alter policy tf_read  on public.template_field   using (public.can_read_template(public.template_of_version(template_version_id)));
--   alter policy ts_read  on public.template_section using (public.can_read_template(public.template_of_version(template_version_id)));
--   alter policy vr_read  on public.validation_rule  using (public.can_read_template(public.template_of_version(template_version_id)));
--   alter policy tf_write on public.template_field   using (public.owns_template(public.template_of_version(template_version_id)));
--   alter policy ts_write on public.template_section using (public.owns_template(public.template_of_version(template_version_id)));
--   alter policy vr_write on public.validation_rule  using (public.owns_template(public.template_of_version(template_version_id)));
--   drop function public.readable_template_version_ids();
--   drop function public.owned_template_version_ids();
-- =============================================================================

create function public.readable_template_version_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tv.id
  from public.template_version tv
  where (select public.is_system_admin() or public.is_curation_staff())
     or tv.template_id in (
          select t.id from public.template t
           where t.is_global or t.owner_user_id = auth.uid()
          union
          select v.template_id
            from public.template_version v
            join public.base b on b.current_template_version_id = v.id
           where b.id in (select public.accessible_base_ids())
        )
$$;

comment on function public.readable_template_version_ids() is
  'Versions de formulaire lisibles par l''appelant (can_read_template vrai sur leur gabarit), evaluees une fois par requete dans les politiques RLS.';

create function public.owned_template_version_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select tv.id
  from public.template_version tv
  where (select public.is_system_admin())
     or tv.template_id in (select t.id from public.template t where t.owner_user_id = auth.uid())
$$;

comment on function public.owned_template_version_ids() is
  'Versions de formulaire modifiables par l''appelant (owns_template vrai sur leur gabarit), evaluees une fois par requete dans les politiques RLS.';

revoke all on function public.readable_template_version_ids() from public, anon;
grant execute on function public.readable_template_version_ids() to authenticated;
revoke all on function public.owned_template_version_ids() from public, anon;
grant execute on function public.owned_template_version_ids() to authenticated;

alter policy tf_read on public.template_field
  using (template_version_id in (select public.readable_template_version_ids()));
alter policy ts_read on public.template_section
  using (template_version_id in (select public.readable_template_version_ids()));
alter policy vr_read on public.validation_rule
  using (template_version_id in (select public.readable_template_version_ids()));

alter policy tf_write on public.template_field
  using (template_version_id in (select public.owned_template_version_ids()));
alter policy ts_write on public.template_section
  using (template_version_id in (select public.owned_template_version_ids()));
alter policy vr_write on public.validation_rule
  using (template_version_id in (select public.owned_template_version_ids()));
