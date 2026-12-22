-- Vitesse : ouvrir une fiche (patient ou visite) sans refaire deux fois le même travail.
--
-- La durée d'ouverture d'une fiche dépend surtout de la taille du formulaire, pas du nombre
-- de patients. Sur un formulaire fictif de 402 variables et 238 règles, ouvrir une fiche
-- patient pour la modifier prenait ~190 ms côté serveur et une visite ~125 ms. Causes,
-- toutes dans le calcul du contexte (corps de 20261216233000) :
--
-- (1) `form_record_context_json_group_context_base` calculait les variables masquées des
--     versions active et historique, puis `form_record_context_json_base` les recalculait.
--     Elles sont calculées une fois et transmises. Quand la fiche est sur la version
--     active (cas courant), le calcul historique réutilise le calcul actif : mêmes
--     arguments, fonction STABLE, même résultat.
-- (2) La définition du formulaire (`form_record_definition`) était construite deux fois
--     quand les versions historique et active sont la même : elle est réutilisée.
-- (3) La provenance de chaque valeur était lue par une requête par valeur. Elle est lue en
--     une requête : même table, même filtre (type, fiche, clé, empreinte de la valeur
--     actuelle), même ordre, première ligne par clé.
-- (4) Pour une visite, l'appartenance d'un champ aux groupes répétables était recherchée
--     par champ (template_section_field_keys appelée ~110 fois). Les clés des groupes sont
--     lues une fois par version, puis chaque champ est testé dans ce tableau.
--
-- Le corps de `form_record_context_json_base` devient `form_record_context_json_base_prepared`,
-- qui reçoit les définitions et les variables masquées ; `form_record_context_json_base`
-- garde sa signature et l'appelle. En dehors des points ci-dessus, les corps sont recopiés à
-- l'identique de 20261216233000. Signatures, SECURITY DEFINER, search_path et droits des
-- fonctions existantes sont inchangés ; la nouvelle fonction n'est exécutable par aucun rôle
-- applicatif.
--
-- Retour arrière : réappliquer les deux corps de 20261216233000, puis
-- `drop function public.form_record_context_json_base_prepared(text, uuid, uuid, bigint,
-- bigint, uuid, uuid, jsonb, text, uuid, timestamptz, text, jsonb, jsonb, text[], text[]);`

begin;

create or replace function public.form_record_context_json_base_prepared(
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
  p_encounter_type text,
  p_historical_definition jsonb,
  p_active_definition jsonb,
  p_active_hidden text[],
  p_historical_hidden text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_scope text := p_record_kind;
  -- Définitions et variables masquées : calculées une fois par l'appelant et transmises.
  v_historical_definition jsonb := p_historical_definition;
  v_active_definition jsonb := p_active_definition;
  v_hidden text[] := coalesce(p_active_hidden, '{}');
  -- Transmis par l'appelant ; sinon calculé au premier champ obligatoire qui en a besoin.
  v_historical_hidden text[] := p_historical_hidden;
  -- Provenance : la plus récente pour la valeur actuelle de chaque clé, lue en une requête
  -- au lieu d'une requête par valeur (même filtre, même ordre, première ligne par clé).
  -- (5) Clés historiques de la portée, lues une fois : le second parcours testait chaque
  -- champ actif contre tout le tableau historique (402 × 402 sur le formulaire mesuré).
  v_historical_keys text[] := (
    select coalesce(array_agg(h.value ->> 'fieldKey'), '{}')
      from jsonb_array_elements(coalesce(p_historical_definition -> 'fields', '[]'::jsonb)) h(value)
     where h.value ->> 'scope' = p_record_kind
  );
  v_provenance_by_key jsonb := (
    select coalesce(jsonb_object_agg(x.field_key, x.provenance), '{}'::jsonb)
      from (
        select distinct on (rp.field_key)
               rp.field_key,
               jsonb_build_object(
                 'origin', rp.origin,
                 'captured_by', rp.captured_by,
                 'captured_at', rp.captured_at,
                 'definition_revision', rp.definition_revision,
                 'operation_id', rp.operation_id
               ) as provenance
          from jsonb_each(case when jsonb_typeof(p_data) = 'object' then p_data else '{}'::jsonb end) d
          join public.record_field_provenance rp
            on rp.record_kind = p_record_kind
           and rp.record_id = p_record_id
           and rp.field_key = d.key
           and rp.value_fingerprint = public.form_record_value_fingerprint(d.value)
         order by rp.field_key, rp.captured_at desc, rp.id desc
      ) x
  );
  -- (2) Définitions actives indexées par clé, construites une fois. En cas de clé
  -- répétée, la première dans l'ordre du tableau l'emporte, comme le `limit 1`
  -- d'origine sur jsonb_array_elements.
  v_active_by_key jsonb := (
    select coalesce(jsonb_object_agg(x.value ->> 'fieldKey', x.value order by x.n desc), '{}'::jsonb)
      from jsonb_array_elements(coalesce(v_active_definition -> 'fields', '[]'::jsonb))
           with ordinality as x(value, n)
     where x.value ->> 'scope' = v_scope
       and x.value ->> 'fieldKey' is not null
  );
  -- (3) Champs accumulés dans un tableau, converti une fois à la fin.
  v_field_items jsonb[] := '{}';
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
    v_active_field := v_active_by_key -> v_key;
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
      v_provenance := v_provenance_by_key -> v_key;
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
    v_field_items := array_append(v_field_items, v_item);
  end loop;

  -- Un champ actif absent de la definition historique est expose sans valeur,
  -- y compris si le gabarit porte un defaultValue : ce default n'est jamais
  -- materialise dans la fiche existante.
  for v_field in
    select x.value
      from jsonb_array_elements(coalesce(v_active_definition -> 'fields', '[]'::jsonb)) x(value)
     where x.value ->> 'scope' = v_scope
       and not coalesce(x.value ->> 'fieldKey' = any(v_historical_keys), false)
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
      v_provenance := v_provenance_by_key -> v_key;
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
    v_field_items := array_append(v_field_items, v_item);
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
    'fields', to_jsonb(v_field_items),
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
revoke all on function public.form_record_context_json_base_prepared(text, uuid, uuid, bigint, bigint, uuid, uuid, jsonb, text, uuid, timestamptz, text, jsonb, jsonb, text[], text[])
  from public, anon, authenticated;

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
  v_historical_definition jsonb := public.form_record_definition(p_historical_version);
begin
  return public.form_record_context_json_base_prepared(
    p_record_kind, p_record_id, p_base_id, p_record_revision, p_active_revision,
    p_historical_version, p_active_version, p_data, p_validation_status,
    p_created_by, p_created_at, p_encounter_type,
    v_historical_definition,
    case when p_active_version is not distinct from p_historical_version
         then v_historical_definition
         else public.form_record_definition(p_active_version) end,
    coalesce(public.visibility_hidden_fields(p_active_version, p_data), '{}'),
    null
  );
end
$$;

create or replace function public.form_record_context_json_group_context_base(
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
  v_context jsonb;
  -- (3) Champs accumulés dans un tableau, converti une fois à la fin.
  v_field_items jsonb[] := '{}';
  v_values jsonb;
  v_item jsonb;
  v_key text;
  v_scope text := p_record_kind;
  v_group_section_key text;
  v_effective_encounter_type text := p_encounter_type;
  v_out_of_group boolean := false;
  v_historical_out_of_group boolean := false;
  v_group_applies boolean := true;
  v_encounter_type_applies boolean := true;
  v_active_hidden text[] := coalesce(public.visibility_hidden_fields(p_active_version, p_data), '{}');
  -- Même version, mêmes données : même résultat, calculé une fois.
  v_historical_hidden text[] := case
    when p_historical_version is not distinct from p_active_version then v_active_hidden
    else coalesce(public.visibility_hidden_fields(p_historical_version, p_data), '{}')
  end;
  v_historical_definition jsonb := public.form_record_definition(p_historical_version);
  v_active_definition jsonb := case
    when p_active_version is not distinct from p_historical_version then v_historical_definition
    else public.form_record_definition(p_active_version)
  end;
  -- Clés des groupes répétables, lues une fois par version au lieu d'une fois par champ.
  v_active_repeatable_keys text[] := '{}';
  v_historical_repeatable_keys text[] := '{}';
  v_active_group_keys text[] := '{}';
  v_historical_group_keys text[] := '{}';
  v_current_missing jsonb := '[]'::jsonb;
  v_historical_missing jsonb := '[]'::jsonb;
  v_obligations jsonb := '[]'::jsonb;
  v_value jsonb;
  v_is_historical boolean;
  v_field record;
begin
  if p_record_kind not in ('patient', 'encounter') then
    perform public.form_record_error('FORM_SCOPE_INCOMPATIBLE', 'record_kind');
  end if;

  if p_record_kind = 'encounter' then
    select e.group_section_key
      into v_group_section_key
      from public.encounter e
      join public.patient p on p.id = e.patient_id
     where e.id = p_record_id
       and p.base_id = p_base_id
       and p.deleted_at is null
       and e.deleted_at is null;
    if not found then
      perform public.form_record_error('FORM_RECORD_FORBIDDEN', 'encounter_unavailable');
    end if;
    -- Dans une occurrence, le groupe remplace encounter_types. Le filtre de groupe ci-dessous
    -- retirera les autres champs après le calcul de base, sans perdre les valeurs du groupe.
    if v_group_section_key is not null then
      v_effective_encounter_type := null;
      -- Champs du groupe de l'occurrence, si ce groupe est un groupe répétable de premier
      -- niveau dans la version ; sinon aucun.
      select coalesce(array_agg(k.field_key), '{}') into v_active_group_keys
        from public.template_section_field_keys(p_active_version, v_group_section_key) k
       where exists (
         select 1
           from public.template_section s
          where s.template_version_id = p_active_version
            and s.section_key = v_group_section_key
            and s.parent_section_id is null
            and s.is_repeatable
       );
      select coalesce(array_agg(k.field_key), '{}') into v_historical_group_keys
        from public.template_section_field_keys(p_historical_version, v_group_section_key) k
       where exists (
         select 1
           from public.template_section s
          where s.template_version_id = p_historical_version
            and s.section_key = v_group_section_key
            and s.parent_section_id is null
            and s.is_repeatable
       );
    else
      -- Champs de tous les groupes répétables de premier niveau de la version.
      select coalesce(array_agg(k.field_key), '{}') into v_active_repeatable_keys
        from public.template_section s
        cross join lateral public.template_section_field_keys(p_active_version, s.section_key) k
       where s.template_version_id = p_active_version
         and s.parent_section_id is null
         and s.is_repeatable;
      select coalesce(array_agg(k.field_key), '{}') into v_historical_repeatable_keys
        from public.template_section s
        cross join lateral public.template_section_field_keys(p_historical_version, s.section_key) k
       where s.template_version_id = p_historical_version
         and s.parent_section_id is null
         and s.is_repeatable;
    end if;
  end if;

  v_context := public.form_record_context_json_base_prepared(
    p_record_kind,
    p_record_id,
    p_base_id,
    p_record_revision,
    p_active_revision,
    p_historical_version,
    p_active_version,
    p_data,
    p_validation_status,
    p_created_by,
    p_created_at,
    v_effective_encounter_type,
    v_historical_definition,
    v_active_definition,
    v_active_hidden,
    v_historical_hidden
  );

  v_values := coalesce(v_context -> 'values', '{}'::jsonb);

  -- Applicabilité et exposition des valeurs suivent la définition active pour les champs
  -- présentés. Les définitions inactives restent décrites, mais ne deviennent pas saisissables.
  for v_item in
    select x.value
      from jsonb_array_elements(coalesce(v_context -> 'fields', '[]'::jsonb)) x(value)
  loop
    v_key := v_item ->> 'field_key';
    v_out_of_group := false;

    if p_record_kind = 'encounter'
       and jsonb_typeof(v_item -> 'active_definition') = 'object' then
      if v_group_section_key is not null then
        v_out_of_group := not coalesce(v_key = any(v_active_group_keys), false);
      else
        v_out_of_group := coalesce(v_key = any(v_active_repeatable_keys), false);
      end if;

      -- Une valeur d'un champ historique ne peut pas changer silencieusement de portée entre
      -- versions. Les champs définis dans les deux versions doivent appartenir au groupe dans
      -- chacune d'elles; les additions actives ne sont, elles, évaluées que dans la version active.
      if v_item ->> 'definition_state' = 'defined' then
        if v_group_section_key is not null then
          v_historical_out_of_group := not coalesce(v_key = any(v_historical_group_keys), false);
        else
          v_historical_out_of_group := coalesce(v_key = any(v_historical_repeatable_keys), false);
        end if;
        v_out_of_group := v_out_of_group or v_historical_out_of_group;
      end if;
    end if;

    if v_out_of_group then
      v_item := (v_item - 'value' - 'missing_code') || jsonb_build_object(
        'applicability', 'not_applicable',
        'applicability_reason', case
          when v_item ->> 'applicability_reason' in ('rule_hidden', 'definition_incompatible', 'not_in_active_definition')
            then v_item ->> 'applicability_reason'
          else 'repeatable_group'
        end,
        'value_state', 'not_applicable',
        'provenance', null
      );
      v_values := v_values - v_key;
    end if;

    v_field_items := array_append(v_field_items, v_item);
  end loop;

  -- Les obligations courantes sont calculées uniquement sur la définition active. Les formules
  -- sont lues pour les exclure des champs à saisir; leur contenu n'est jamais interprété ici.
  for v_field in
    select f.*
      from public.template_field f
     where f.template_version_id = p_active_version
       and f.scope = v_scope
       and f.required
       and f.formula is null
     order by f.display_order, f.field_key
  loop
    v_group_applies := true;
    v_encounter_type_applies := true;
    if p_record_kind = 'encounter' then
      if v_group_section_key is not null then
        v_group_applies := coalesce(v_field.field_key = any(v_active_group_keys), false);
      else
        v_group_applies := not coalesce(v_field.field_key = any(v_active_repeatable_keys), false);
        v_encounter_type_applies := p_encounter_type is null
          or v_field.encounter_types is null
          or cardinality(v_field.encounter_types) = 0
          or p_encounter_type = any(v_field.encounter_types);
      end if;
    end if;

    v_value := p_data -> v_field.field_key;
    if v_group_applies
       and v_encounter_type_applies
       and not (v_field.field_key = any(v_active_hidden))
       and (p_data is null
            or not (p_data ? v_field.field_key)
            or v_value is null
            or jsonb_typeof(v_value) = 'null'
            or (jsonb_typeof(v_value) = 'string' and v_value #>> '{}' = '')) then
      v_is_historical := exists (
        select 1
          from public.template_field h
         where h.template_version_id = p_historical_version
           and h.scope = v_scope
           and h.field_key = v_field.field_key
           and (p_record_kind <> 'encounter' or (
             (v_group_section_key is not null
              and coalesce(h.field_key = any(v_historical_group_keys), false))
             or (v_group_section_key is null
              and not coalesce(h.field_key = any(v_historical_repeatable_keys), false))
           ))
      );
      v_obligations := v_obligations || jsonb_build_array(jsonb_build_object(
        'field_key', v_field.field_key,
        'label', v_field.label,
        'definition_revision', case when v_is_historical then p_historical_version else p_active_version end,
        'reason', case when v_is_historical then 'missing_value' else 'not_defined' end
      ));
      v_current_missing := v_current_missing || jsonb_build_array(v_field.field_key);
    end if;
  end loop;

  -- L'historique garde sa propre version de champs, de groupes répétables et de filtres.
  for v_field in
    select f.*
      from public.template_field f
     where f.template_version_id = p_historical_version
       and f.scope = v_scope
       and f.required
       and f.formula is null
     order by f.display_order, f.field_key
  loop
    v_group_applies := true;
    v_encounter_type_applies := true;
    if p_record_kind = 'encounter' then
      if v_group_section_key is not null then
        v_group_applies := coalesce(v_field.field_key = any(v_historical_group_keys), false);
      else
        v_group_applies := not coalesce(v_field.field_key = any(v_historical_repeatable_keys), false);
        v_encounter_type_applies := p_encounter_type is null
          or v_field.encounter_types is null
          or cardinality(v_field.encounter_types) = 0
          or p_encounter_type = any(v_field.encounter_types);
      end if;
    end if;

    v_value := p_data -> v_field.field_key;
    if v_group_applies
       and v_encounter_type_applies
       and not (v_field.field_key = any(v_historical_hidden))
       and (p_data is null
            or not (p_data ? v_field.field_key)
            or v_value is null
            or jsonb_typeof(v_value) = 'null'
            or (jsonb_typeof(v_value) = 'string' and v_value #>> '{}' = '')) then
      v_historical_missing := v_historical_missing || jsonb_build_array(v_field.field_key);
    end if;
  end loop;

  return v_context || jsonb_build_object(
    'fields', to_jsonb(v_field_items),
    'values', v_values,
    'current_obligations', v_obligations,
    'completeness', coalesce(v_context -> 'completeness', '{}'::jsonb) || jsonb_build_object(
      'current_missing_field_keys', v_current_missing,
      'current_missing_count', jsonb_array_length(v_current_missing),
      'current_complete', jsonb_array_length(v_current_missing) = 0,
      'historical_missing_field_keys', v_historical_missing,
      'historical_missing_count', jsonb_array_length(v_historical_missing),
      'historical_complete', jsonb_array_length(v_historical_missing) = 0
    ),
    'encounter_type', p_encounter_type
  );
end
$$;

commit;
