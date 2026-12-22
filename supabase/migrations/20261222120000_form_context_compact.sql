-- Vitesse : ouvrir une fiche pour la modifier sans télécharger le formulaire quatre fois.
--
-- `read_patient_form_context` et `read_encounter_form_context` renvoient la définition
-- complète du formulaire deux fois (`historical_definition`, `active_definition`) et, pour
-- chaque variable, sa définition historique et active (`definition`, `active_definition`).
-- L'application n'en lit que l'identifiant de version de `active_definition` : elle a déjà
-- les variables par sa propre lecture du formulaire, gardée en mémoire. Sur le plus gros
-- formulaire en production (591 variables, définition de ~592 000 caractères), une fiche
-- patient ouverte pour modification faisait ainsi transiter ~1,8 Mo de JSON.
--
-- Deux lectures compactes renvoient le même contexte, calculé par les mêmes fonctions, avec :
--   - `historical_definition` et `active_definition` réduites à `definitionRevision` et
--     `version` (identifiant, numéro, statut, provenance de la version) ;
--   - chaque élément de `fields` sans `definition` ni `active_definition`.
-- Tout le reste (valeurs, applicabilité, provenance, obligations, complétude, couverture
-- diagnostique, empreinte du contexte) est inchangé. L'empreinte ne dépend pas des
-- définitions : une écriture faite après une lecture compacte est contrôlée exactement comme
-- avant.
--
-- Les lectures complètes restent en place : l'application revient vers elles face à un
-- serveur qui n'a pas encore cette migration. Les nouvelles fonctions sont SECURITY INVOKER
-- et appellent les lectures complètes, qui gardent leurs contrôles d'accès.
--
-- Retour arrière :
--   drop function public.read_patient_form_context_compact(uuid, uuid);
--   drop function public.read_encounter_form_context_compact(uuid, uuid);
--   drop function public.form_record_context_compact(jsonb);

begin;

create function public.form_record_context_compact(p_context jsonb)
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
    when jsonb_typeof(p_context) is distinct from 'object' then p_context
    else p_context
      || (
        select coalesce(jsonb_object_agg(d.key,
                 case when jsonb_typeof(d.value) = 'object' then (
                   select coalesce(jsonb_object_agg(h.key, h.value), '{}'::jsonb)
                     from jsonb_each(d.value) h
                    where h.key in ('definitionRevision', 'version')
                 ) else d.value end), '{}'::jsonb)
          from jsonb_each(p_context) d
         where d.key in ('historical_definition', 'active_definition')
      )
      || case
        when jsonb_typeof(p_context -> 'fields') = 'array' then jsonb_build_object('fields', (
          select coalesce(jsonb_agg(
                   case when jsonb_typeof(x.value) = 'object'
                        then x.value - 'definition' - 'active_definition'
                        else x.value end
                   order by x.n), '[]'::jsonb)
            from jsonb_array_elements(p_context -> 'fields') with ordinality as x(value, n)
        ))
        else '{}'::jsonb
      end
  end
$$;
comment on function public.form_record_context_compact(jsonb) is
  'Contexte de fiche sans les copies de définition que l''application ne lit pas (vitesse, 20261222120000).';
revoke all on function public.form_record_context_compact(jsonb) from public, anon;
grant execute on function public.form_record_context_compact(jsonb) to authenticated;

create function public.read_patient_form_context_compact(p_base_id uuid, p_patient_id uuid)
returns jsonb
language sql
security invoker
set search_path = public, pg_temp
as $$
  select public.form_record_context_compact(public.read_patient_form_context(p_base_id, p_patient_id))
$$;
comment on function public.read_patient_form_context_compact(uuid, uuid) is
  'read_patient_form_context sans les copies de définition non lues par l''application (20261222120000).';
revoke all on function public.read_patient_form_context_compact(uuid, uuid) from public, anon;
grant execute on function public.read_patient_form_context_compact(uuid, uuid) to authenticated;

create function public.read_encounter_form_context_compact(p_base_id uuid, p_encounter_id uuid)
returns jsonb
language sql
security invoker
set search_path = public, pg_temp
as $$
  select public.form_record_context_compact(public.read_encounter_form_context(p_base_id, p_encounter_id))
$$;
comment on function public.read_encounter_form_context_compact(uuid, uuid) is
  'read_encounter_form_context sans les copies de définition non lues par l''application (20261222120000).';
revoke all on function public.read_encounter_form_context_compact(uuid, uuid) from public, anon;
grant execute on function public.read_encounter_form_context_compact(uuid, uuid) to authenticated;

commit;
