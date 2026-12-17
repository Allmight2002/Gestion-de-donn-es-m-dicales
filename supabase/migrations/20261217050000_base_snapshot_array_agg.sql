-- =============================================================================
-- 20261217050000_base_snapshot_array_agg.sql
--
-- Téléchargement de la base pour la saisie hors ligne (`download_base_snapshot`) :
-- 0,81 s à 2 000 patients (10 Mo de JSON), dont l'essentiel tient à `jsonb_agg`.
--
-- Cause : `jsonb_agg` relit chaque élément déjà en jsonb pour l'ajouter au tableau
-- en construction ; sur 2 000 fiches de 4,5 Ko, l'agrégat des patients coûte à lui
-- seul environ 0,55 s. `to_jsonb(array_agg(...))` construit d'abord un tableau de
-- jsonb puis le convertit en une passe : même tableau, même ordre, mêmes valeurs
-- nulles, même résultat nul sur zéro ligne (repris par les `coalesce` existants).
-- Par ailleurs, la liste des versions utilisées par les fiches et les rencontres
-- était recalculée quatre fois ; elle l'est une seule fois (CTE `rv`, et `cur`
-- pour la version courante de la base).
--
-- Résultat : contenu identique au texte près (vérifié par
-- test/base-snapshot-array-agg.test.ts contre la définition précédente, en tant
-- qu'administrateur et en tant qu'utilisateur sous RLS). Même signature, même mode
-- (sql, stable, security invoker), droits d'exécution inchangés.
--
-- Mesures (base embarquée, 2 000 patients, 1 000 + 1 000 rencontres, formulaire de
-- 402 variables, en tant qu'utilisateur, médiane de 6) : 0,81 s → 0,41 s.
--
-- Retour arrière : réappliquer `download_base_snapshot` de
-- 20261001101500_repeatable_group_labels.sql.
-- =============================================================================

create or replace function public.download_base_snapshot(p_base_id uuid)
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with rv as materialized (
    select p.template_version_id as tvid from public.patient p
      where p.base_id = p_base_id and p.deleted_at is null
    union
    select e.template_version_id from public.encounter e
      join public.patient p on p.id = e.patient_id
      where p.base_id = p_base_id and p.deleted_at is null and e.deleted_at is null
  ), cur as materialized (
    select b.current_template_version_id as tvid from public.base b
      where b.id = p_base_id and b.current_template_version_id is not null
  )
  select jsonb_build_object(
    'base', (
      select jsonb_build_object('id', b.id, 'name', b.name, 'templateVersionId', b.current_template_version_id)
      from public.base b where b.id = p_base_id
    ),
    'fields', coalesce((
      select to_jsonb(array_agg(jsonb_build_object(
        'id', tf.id, 'fieldKey', tf.field_key, 'label', tf.label,
        'description', tf.description, 'defaultValue', tf.default_value,
        'scope', tf.scope, 'type', tf.type, 'isMultiple', tf.is_multiple,
        'displayOrder', tf.display_order,
        'section', tf.section, 'unit', tf.unit, 'allowedValues', tf.allowed_values,
        'allowedOptions', tf.allowed_options,
        'required', tf.required, 'minValue', tf.min_value, 'maxValue', tf.max_value,
        'allowMissingCodes', tf.allow_missing_codes, 'missingReasons', to_jsonb(tf.missing_reasons),
        'formula', tf.formula,
        'encounterTypes', to_jsonb(tf.encounter_types)
      ) order by tf.display_order, tf.field_key))
      from public.template_field tf
      where tf.template_version_id = (select current_template_version_id from public.base where id = p_base_id)
    ), '[]'::jsonb),
    'sections', coalesce((
      select to_jsonb(array_agg(jsonb_build_object(
        'id', ts.id, 'parentSectionKey', (select p.section_key from public.template_section p where p.id = ts.parent_section_id), 'sectionKey', ts.section_key, 'label', ts.label, 'displayOrder', ts.display_order,
        'isRepeatable', ts.is_repeatable, 'addLabel', ts.add_label, 'itemLabel', ts.item_label
      ) order by ts.display_order, ts.section_key))
      from public.template_section ts
      where ts.template_version_id = (select current_template_version_id from public.base where id = p_base_id)
    ), '[]'::jsonb),
    'sectionsByVersion', coalesce((
      select jsonb_object_agg(v.tvid::text, v.sections)
      from (
        select ts.template_version_id as tvid,
               to_jsonb(array_agg(jsonb_build_object(
                 'id', ts.id, 'parentSectionKey', (select p.section_key from public.template_section p where p.id = ts.parent_section_id), 'sectionKey', ts.section_key, 'label', ts.label,
                 'displayOrder', ts.display_order, 'isRepeatable', ts.is_repeatable,
                 'addLabel', ts.add_label, 'itemLabel', ts.item_label
               ) order by ts.display_order, ts.section_key)) as sections
        from public.template_section ts
        where ts.template_version_id in (
          select tvid from rv union select tvid from cur
        )
        group by ts.template_version_id
      ) v
    ), '{}'::jsonb),
    'fieldsByVersion', coalesce((
      select jsonb_object_agg(v.tvid::text, v.fields)
      from (
        select tf.template_version_id as tvid,
               to_jsonb(array_agg(jsonb_build_object(
                 'id', tf.id, 'fieldKey', tf.field_key, 'label', tf.label,
                 'description', tf.description, 'defaultValue', tf.default_value,
                 'scope', tf.scope, 'type', tf.type, 'isMultiple', tf.is_multiple,
                 'displayOrder', tf.display_order,
                 'section', tf.section, 'unit', tf.unit, 'allowedValues', tf.allowed_values,
                 'allowedOptions', tf.allowed_options,
                 'required', tf.required, 'minValue', tf.min_value, 'maxValue', tf.max_value,
                 'allowMissingCodes', tf.allow_missing_codes, 'missingReasons', to_jsonb(tf.missing_reasons),
                 'formula', tf.formula,
                 'encounterTypes', to_jsonb(tf.encounter_types)
               ) order by tf.display_order, tf.field_key)) as fields
        from public.template_field tf
        where tf.template_version_id in (
          select tvid from rv
        )
        group by tf.template_version_id
      ) v
    ), '{}'::jsonb),
    'diagnosisContextByVersion', coalesce((
      select jsonb_object_agg(v.id::text, public.get_diagnosis_context(v.id))
      from public.template_version v where v.id in (
        select tvid from cur union select tvid from rv
      )
    ), '{}'::jsonb),
    'rulesByVersion', coalesce((
      select jsonb_object_agg(v.tvid::text, v.rules)
      from (
        select vr.template_version_id as tvid,
               to_jsonb(array_agg(jsonb_build_object(
                 'id', vr.id, 'rule', vr.rule, 'message', vr.message, 'severity', vr.severity
               ) order by vr.id)) as rules
        from public.validation_rule vr
        where vr.template_version_id in (
          select tvid from rv union select tvid from cur
        )
        group by vr.template_version_id
      ) v
    ), '{}'::jsonb),
    'patients', coalesce((
      select to_jsonb(array_agg(jsonb_build_object(
        'id', p.id, 'code', p.patient_code, 'templateVersionId', p.template_version_id,
        'data', p.data, 'validationStatus', p.validation_status,
        'encounters', coalesce((
          select to_jsonb(array_agg(jsonb_build_object(
            'id', e.id, 'encounterType', e.encounter_type, 'encounterDate', e.encounter_date,
            'validationStatus', e.validation_status, 'ageValue', e.age_value, 'ageUnit', e.age_unit,
            'data', e.data, 'updatedAt', e.updated_at, 'templateVersionId', e.template_version_id,
            'group_section_key', e.group_section_key
          ) order by e.encounter_date))
          from public.encounter e where e.patient_id = p.id and e.deleted_at is null
        ), '[]'::jsonb)
      ) order by p.created_at))
      from public.patient p where p.base_id = p_base_id and p.deleted_at is null
    ), '[]'::jsonb)
  );
$$;
