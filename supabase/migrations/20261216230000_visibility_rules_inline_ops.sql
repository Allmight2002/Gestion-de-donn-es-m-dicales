-- =============================================================================
-- 20261216230000_visibility_rules_inline_ops.sql
--
-- File « À compléter » (`base_completion_queue_page`) et compteur « À faire »
-- (`my_todo_counts`) : vitesse des règles d'affichage, évaluées pour chaque dossier.
--
-- Cause : `visibility_fired_rules_in_context` appelait `rule_apply_op` (plpgsql) pour
-- chaque règle de chaque dossier dont le pilote est renseigné. Pour un formulaire de
-- 238 règles, ces appels coûtaient environ 0,7 ms par dossier, soit l'essentiel du
-- résumé d'une fiche patient.
--
-- Correction : les trois opérateurs les plus courants (`equals`, `not_equals`, `in`)
-- sont écrits en expression, avec exactement le corps de leur branche dans
-- `rule_apply_op` (20261003230000) ; `contains_any` garde son traitement et les
-- comparaisons (`greater_than`, etc.) appellent toujours `rule_apply_op`.
--
-- Résultat inchangé : pour chaque règle, la même expression rend la même valeur que
-- `rule_apply_op`, et la règle se déclenche dans les mêmes cas (pilote absent, ou
-- condition fausse ou indéterminée). Équivalence vérifiée par test sur chaque
-- opérateur et chaque forme de valeur.
--
-- Migration ADDITIVE : aucune table, aucune donnée, aucune signature ne change.
--
-- Retour arrière : réappliquer `visibility_fired_rules_in_context` de 20261005090000.
-- =============================================================================

begin;

create or replace function public.visibility_fired_rules_in_context(p_rules jsonb, p_data jsonb)
returns varbit language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(string_agg(case
           when d.v is null then '1'
           when jsonb_typeof(d.v) = 'null' then '1'
           when jsonb_typeof(d.v) = 'object' and d.v ? '__missing__' then '1'
           when jsonb_typeof(d.v) = 'string' and (d.v #>> '{}') = '' then '1'
           when jsonb_typeof(d.v) = 'array' and jsonb_array_length(d.v) = 0 then '1'
           when (x.e ->> 'op') = 'contains_any' then
             case when coalesce(not (coalesce((x.e ->> 'valid')::boolean, false)
                                     and public.rule_contains_any_hit(d.v, x.e -> 'value')), false)
                  then '1' else '0' end
           -- Corps des branches `equals`, `not_equals` et `in` de `rule_apply_op`, sans
           -- l'appel de fonction.
           when (x.e ->> 'op') = 'equals' then
             case when coalesce(not (coalesce(d.v #>> '{}', '') = coalesce((x.e -> 'value') #>> '{}', '')), false)
                  then '1' else '0' end
           when (x.e ->> 'op') = 'not_equals' then
             case when coalesce(not (coalesce(d.v #>> '{}', '') <> coalesce((x.e -> 'value') #>> '{}', '')), false)
                  then '1' else '0' end
           when (x.e ->> 'op') = 'in' then
             case when coalesce(not (jsonb_typeof(x.e -> 'value') = 'array'
                                     and exists (select 1 from jsonb_array_elements_text(x.e -> 'value') el(t)
                                                  where el.t = (d.v #>> '{}'))), false)
                  then '1' else '0' end
           when coalesce(not public.rule_apply_op(x.e ->> 'op', d.v, x.e -> 'value'), false) then '1'
           else '0'
         end, '' order by x.n), '')::varbit
    from jsonb_array_elements(case when jsonb_typeof(p_rules) = 'array' then p_rules else '[]'::jsonb end)
           with ordinality as x(e, n)
    cross join lateral (select p_data -> (x.e ->> 'driver') as v) d;
$$;

commit;
