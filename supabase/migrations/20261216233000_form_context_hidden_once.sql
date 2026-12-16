-- Vitesse : ouvrir une fiche ne recalcule plus les règles d'affichage pour chaque
-- champ obligatoire.
--
-- Cause. `form_record_context_json_base` (corps de 20260916140000, renommé en
-- 20260919103000) appelait `visibility_hidden_fields(version historique, données)`
-- dans la boucle des champs obligatoires, donc une fois par champ obligatoire. Chaque
-- appel refait le point fixe de toutes les règles « visible ». Sur un formulaire de
-- 402 champs et 238 règles (données fictives), l'ouverture d'une fiche patient
-- appelait cette fonction 57 fois et prenait 1,3 à 2 s.
--
-- Correction. Le corps est recopié à l'identique, avec un seul changement : le
-- résultat est calculé au premier champ obligatoire qui l'utilise, puis réutilisé.
-- Les arguments ne changent pas dans la boucle et la fonction est STABLE, donc le
-- résultat est le même. Si aucun champ obligatoire n'en a besoin, rien n'est
-- calculé, comme avant.
--
-- Signature, propriétaire, SECURITY DEFINER, search_path et droits sont inchangés
-- (CREATE OR REPLACE conserve les droits retirés en 20260916140000 et 20260919103000).
--
-- Retour arrière : réappliquer le corps de 20260916140000 sous le nom
-- form_record_context_json_base.

begin;

create or replace function public.form_record_context_json_base(
  p_record_kind text,
  p_record_id uuid,
  p_base_id uuid,
  p_record_revision bigint,
  p_active_revision bigint,
  p_historical_version uuid,
  p_active_version uuid,
  p_data jsonb,
  p_validation_status text,
  p_created_by uuid,
  p_created_at timestamptz,
  p_encounter_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_scope text := p_record_kind;
  v_historical_definition jsonb := public.form_record_definition(p_historical_version);
  v_active_definition jsonb := public.form_record_definition(p_active_version);
  v_hidden text[] := coalesce(public.visibility_hidden_fields(p_active_version, p_data), '{}');
  -- Calculé une seule fois, au premier champ obligatoire qui en a besoin (voir en-tête).
  v_historical_hidden text[];
  v_fields jsonb := '[]'::jsonb;
  v_values jsonb := '{}'::jsonb;
  v_obligations jsonb := '[]'::jsonb;
  v_current_missing jsonb := '[]'::jsonb;
  v_historical_missing jsonb := '[]'::jsonb;
  v_diagnosis jsonb;
  v_field jsonb;
  v_active_field jsonb;
  v_item jsonb;
  v_provenance jsonb;
  v_value jsonb;
  v_key text;
  v_value_state text;
  v_definition_state text;
  v_applicable boolean;
  v_applicability_reason text;
  v_is_historical boolean;
  v_is_required boolean;
  v_encounter_applies boolean;
  v_f record;
begin
  if p_record_kind not in ('patient', 'encounter') then
    perform public.form_record_error('FORM_SCOPE_INCOMPATIBLE', 'record_kind');
  end if;

  -- Les champs historiques sont toujours projetes, meme si la version active
  -- les masque ou ne les porte plus. La valeur d'un champ non applicable n'est
  -- pas renvoyee : sa presence historique reste protegees par le serveur.
  for v_field in
    select x.value
      from jsonb_array_elements(coalesce(v_historical_definition -> 'fields', '[]'::jsonb)) x(value)
     where x.value ->> 'scope' = v_scope
     order by coalesce((x.value ->> 'displayOrder')::int, 0), x.value ->> 'fieldKey'
  loop
    v_key := v_field ->> 'fieldKey';
    v_active_field := null;
    select x.value into v_active_field
      from jsonb_array_elements(coalesce(v_active_definition -> 'fields', '[]'::jsonb)) x(value)
     where x.value ->> 'fieldKey' = v_key
       and x.value ->> 'scope' = v_scope
     limit 1;
    v_is_historical := true;
    v_encounter_applies := p_record_kind <> 'encounter'
      or p_encounter_type is null
      or v_active_field is null
      or jsonb_typeof(v_active_field -> 'encounterTypes') is distinct from 'array'
      or jsonb_array_length(v_active_field -> 'encounterTypes') = 0
      or (v_active_field -> 'encounterTypes') @> jsonb_build_array(p_encounter_type);
    v_applicable := v_active_field is not null
      and not (v_key = any(v_hidden))
      and v_encounter_applies;
    v_applicability_reason := case
      when v_active_field is null then 'not_in_active_definition'
      when v_key = any(v_hidden) then 'rule_hidden'
      when not v_encounter_applies then 'encounter_type'
      else 'applicable'
    end;
    if v_active_field is not null and (
      v_field ->> 'type' is distinct from v_active_field ->> 'type'
      or v_field ->> 'scope' is distinct from v_active_field ->> 'scope'
      or coalesce(v_field ->> 'formula', '') is distinct from coalesce(v_active_field ->> 'formula', '')
      or coalesce(v_field -> 'isMultiple', 'false'::jsonb) is distinct from coalesce(v_active_field -> 'isMultiple', 'false'::jsonb)
      or coalesce(v_field -> 'encounterTypes', '[]'::jsonb) is distinct from coalesce(v_active_field -> 'encounterTypes', '[]'::jsonb)
    ) then
      v_applicable := false;
      v_applicability_reason := 'definition_incompatible';
    end if;

    v_value := p_data -> v_key;
    v_value_state := case
      when not v_applicable then 'not_applicable'
      when not (p_data ? v_key) or v_value is null or jsonb_typeof(v_value) = 'null' then 'empty'
      when jsonb_typeof(v_value) = 'string' and v_value #>> '{}' = '' then 'empty'
      when jsonb_typeof(v_value) = 'array' and jsonb_array_length(v_value) = 0 then 'empty'
      when jsonb_typeof(v_value) = 'object' and v_value ? '__missing__' then 'explicit_missing'
      else 'present'
    end;
    v_provenance := null;
    if v_applicable and v_value_state in ('present', 'explicit_missing') then
      select jsonb_build_object(
        'origin', rp.origin,
        'captured_by', rp.captured_by,
        'captured_at', rp.captured_at,
        'definition_revision', rp.definition_revision,
        'operation_id', rp.operation_id
      ) into v_provenance
        from public.record_field_provenance rp
       where rp.record_kind = p_record_kind
         and rp.record_id = p_record_id
         and rp.field_key = v_key
         and rp.value_fingerprint = public.form_record_value_fingerprint(v_value)
       order by rp.captured_at desc, rp.id desc
       limit 1;
      if v_provenance is null then
        v_provenance := jsonb_build_object(
          'origin', 'initial',
          'captured_by', p_created_by,
          'captured_at', p_created_at,
          'definition_revision', p_historical_version,
          'operation_id', null
        );
      end if;
    end if;
    v_item := jsonb_build_object(
      'field_key', v_key,
      'definition_revision', p_historical_version,
      'active_definition_revision', p_active_version,
      'scope', v_scope,
      'definition_state', 'defined',
      'applicability', case when v_applicable then 'applicable' else 'not_applicable' end,
      'applicability_reason', v_applicability_reason,
      'value_state', v_value_state,
      'provenance', v_provenance,
      'definition', v_field,
      'active_definition', v_active_field
    );
    if v_applicable and v_value_state in ('present', 'explicit_missing') then
      v_item := v_item || jsonb_build_object('value', v_value);
      v_values := v_values || jsonb_build_object(v_key, v_value);
    end if;
    if v_value_state = 'explicit_missing' then
      v_item := v_item || jsonb_build_object('missing_code', v_value ->> '__missing__');
    end if;
    v_fields := v_fields || jsonb_build_array(v_item);
  end loop;

  -- Un champ actif absent de la definition historique est expose sans valeur,
  -- y compris si le gabarit porte un defaultValue : ce default n'est jamais
  -- materialise dans la fiche existante.
  for v_field in
    select x.value
      from jsonb_array_elements(coalesce(v_active_definition -> 'fields', '[]'::jsonb)) x(value)
     where x.value ->> 'scope' = v_scope
       and not exists (
         select 1
           from jsonb_array_elements(coalesce(v_historical_definition -> 'fields', '[]'::jsonb)) h(value)
          where h.value ->> 'fieldKey' = x.value ->> 'fieldKey'
            and h.value ->> 'scope' = v_scope
       )
     order by coalesce((x.value ->> 'displayOrder')::int, 0), x.value ->> 'fieldKey'
  loop
    v_key := v_field ->> 'fieldKey';
    v_encounter_applies := p_record_kind <> 'encounter'
      or p_encounter_type is null
      or jsonb_typeof(v_field -> 'encounterTypes') is distinct from 'array'
      or jsonb_array_length(v_field -> 'encounterTypes') = 0
      or (v_field -> 'encounterTypes') @> jsonb_build_array(p_encounter_type);
    v_applicable := not (v_key = any(v_hidden)) and v_encounter_applies;
    v_value := p_data -> v_key;
    v_value_state := case
      when not v_applicable then 'not_applicable'
      when not (p_data ? v_key) or v_value is null or jsonb_typeof(v_value) = 'null' then 'empty'
      when jsonb_typeof(v_value) = 'string' and v_value #>> '{}' = '' then 'empty'
      when jsonb_typeof(v_value) = 'array' and jsonb_array_length(v_value) = 0 then 'empty'
      when jsonb_typeof(v_value) = 'object' and v_value ? '__missing__' then 'explicit_missing'
      else 'present'
    end;
    v_provenance := null;
    if v_applicable and v_value_state in ('present', 'explicit_missing') then
      select jsonb_build_object(
        'origin', rp.origin,
        'captured_by', rp.captured_by,
        'captured_at', rp.captured_at,
        'definition_revision', rp.definition_revision,
        'operation_id', rp.operation_id
      ) into v_provenance
        from public.record_field_provenance rp
       where rp.record_kind = p_record_kind
         and rp.record_id = p_record_id
         and rp.field_key = v_key
         and rp.value_fingerprint = public.form_record_value_fingerprint(v_value)
       order by rp.captured_at desc, rp.id desc
       limit 1;
      if v_provenance is null then
        v_provenance := jsonb_build_object(
          'origin', 'initial',
          'captured_by', p_created_by,
          'captured_at', p_created_at,
          'definition_revision', p_active_version,
          'operation_id', null
        );
      end if;
    end if;
    v_item := jsonb_build_object(
      'field_key', v_key,
      'definition_revision', p_active_version,
      'active_definition_revision', p_active_version,
      'scope', v_scope,
      'definition_state', 'not_defined',
      'applicability', case when v_applicable then 'applicable' else 'not_applicable' end,
      'applicability_reason', case
        when v_key = any(v_hidden) then 'rule_hidden'
        when not v_encounter_applies then 'encounter_type'
        else 'new_addition'
      end,
      'value_state', v_value_state,
      'provenance', v_provenance,
      'definition', v_field,
      'active_definition', v_field
    );
    if v_applicable and v_value_state in ('present', 'explicit_missing') then
      v_item := v_item || jsonb_build_object('value', v_value);
      v_values := v_values || jsonb_build_object(v_key, v_value);
    end if;
    if v_value_state = 'explicit_missing' then
      v_item := v_item || jsonb_build_object('missing_code', v_value ->> '__missing__');
    end if;
    v_fields := v_fields || jsonb_build_array(v_item);
  end loop;

  -- Les obligations sont calculees sur la definition active mais restent un
  -- resultat distinct de la couverture diagnostique et du statut clinique.
  for v_f in
    select f.*
      from public.template_field f
     where f.template_version_id = p_active_version
       and f.scope = v_scope
       and f.required
     order by f.display_order, f.field_key
  loop
    v_encounter_applies := v_scope <> 'encounter'
      or p_encounter_type is null
      or v_f.encounter_types is null
      or cardinality(v_f.encounter_types) = 0
      or p_encounter_type = any(v_f.encounter_types);
    v_value := p_data -> v_f.field_key;
    if v_encounter_applies and not (v_f.field_key = any(v_hidden))
       and (not (p_data ? v_f.field_key)
            or v_value is null
            or jsonb_typeof(v_value) = 'null'
            or (jsonb_typeof(v_value) = 'string' and v_value #>> '{}' = '')) then
      v_is_historical := exists (
        select 1 from public.template_field h
         where h.template_version_id = p_historical_version
           and h.scope = v_scope
           and h.field_key = v_f.field_key
      );
      v_obligations := v_obligations || jsonb_build_array(jsonb_build_object(
        'field_key', v_f.field_key,
        'label', v_f.label,
        'definition_revision', case when v_is_historical then p_historical_version else p_active_version end,
        'reason', case when v_is_historical then 'missing_value' else 'not_defined' end
      ));
      v_current_missing := v_current_missing || jsonb_build_array(v_f.field_key);
    end if;
  end loop;

  for v_f in
    select f.*
      from public.template_field f
     where f.template_version_id = p_historical_version
       and f.scope = v_scope
       and f.required
     order by f.display_order, f.field_key
  loop
    v_encounter_applies := v_scope <> 'encounter'
      or p_encounter_type is null
      or v_f.encounter_types is null
      or cardinality(v_f.encounter_types) = 0
      or p_encounter_type = any(v_f.encounter_types);
    v_value := p_data -> v_f.field_key;
    if v_encounter_applies and v_historical_hidden is null then
      v_historical_hidden := coalesce(public.visibility_hidden_fields(p_historical_version, p_data), '{}');
    end if;
    if v_encounter_applies
       and not (v_f.field_key = any(v_historical_hidden))
       and (not (p_data ? v_f.field_key)
            or v_value is null
            or jsonb_typeof(v_value) = 'null'
            or (jsonb_typeof(v_value) = 'string' and v_value #>> '{}' = '')) then
      v_historical_missing := v_historical_missing || jsonb_build_array(v_f.field_key);
    end if;
  end loop;

  v_diagnosis := public.diagnosis_coverage_in_context(
    p_active_version, v_scope, coalesce(p_data, '{}'::jsonb),
    coalesce(v_active_definition -> 'diagnosisContext', '[]'::jsonb)
  );

  return jsonb_build_object(
    'record_kind', p_record_kind,
    'record_id', p_record_id,
    'record_revision', p_record_revision,
    'base_id', p_base_id,
    'active_revision', p_active_revision,
    'record_definition_revision', p_historical_version,
    'historical_definition', v_historical_definition,
    'active_definition', v_active_definition,
    'fields', v_fields,
    'values', v_values,
    'current_obligations', v_obligations,
    'completeness', jsonb_build_object(
      'current_missing_field_keys', v_current_missing,
      'current_missing_count', jsonb_array_length(v_current_missing),
      'current_complete', jsonb_array_length(v_current_missing) = 0,
      'historical_missing_field_keys', v_historical_missing,
      'historical_missing_count', jsonb_array_length(v_historical_missing),
      'historical_complete', jsonb_array_length(v_historical_missing) = 0
    ),
    'diagnosis_coverage', v_diagnosis,
    'validation_status', p_validation_status,
    'encounter_type', p_encounter_type
  );
end
$$;

commit;
