-- Vitesse : import de fichiers et enregistrement d'une fiche sans recalcul inutile des
-- variables masquees.
--
-- Chaque fiche ecrite passe par le declencheur `assert_curated_complete`. Pour un import,
-- cela fait trois passages par ligne (patient, visite, puis la mise a jour du patient qui
-- recalcule sa date d'inclusion). Sur un formulaire de 402 variables et 238 regles
-- (donnees fictives), un lot de 150 lignes prenait environ 11 s, et le lot de 300 lignes
-- envoye par l'application depassait le delai de 8 s du serveur. Quatre causes :
--
-- (1) `visibility_hidden_fields` appelait `template_section_field_keys` pour chaque regle
--     de bloc a chaque passe du point fixe, et testait l'appartenance par un parcours du
--     tableau des variables masquees. Les cibles de toutes les regles sont desormais
--     calculees en une requete, avec la meme definition (le bloc, ses sous-blocs non
--     repetables, puis les variables rattachees par `section_id` ou par `section`, triees
--     par cle). Chaque cle recoit un numero, et l'appartenance est un acces direct. Apres
--     la premiere passe, seules les regles encore satisfaites dont le pilote vient d'etre
--     masque sont revues : les autres ne peuvent plus rien ajouter. Memes variables, dans
--     le meme ordre.
-- (2) `assert_block_hidden_values` parcourait chaque bloc masque meme quand la fiche n'a
--     aucune valeur dans une variable masquee. Au point fixe, chaque variable d'un bloc
--     masque est dans la liste des variables masquees : sans valeur non nulle parmi elles,
--     aucun refus n'est possible et la fonction s'arrete.
-- (3) `form_record_assert_no_changed_hidden_values` calculait les variables masquees
--     avant de regarder si une valeur avait change. Elle ne refuse qu'une valeur non nulle
--     reecrite : sans aucune, elle s'arrete avant le calcul (mise a jour de la date
--     d'inclusion, du statut, suppression logique).
-- (4) `form_record_assert_known_data` faisait deux lectures par cle de la fiche. Elle
--     cherche desormais en une requete la premiere cle fautive, dans le meme ordre, et
--     renvoie la meme erreur.
--
-- Memes refus, memes codes et memes messages. Le test
-- test/import-hidden-checks-once.test.ts compare l'ancienne et la nouvelle definition de
-- chaque fonction sur des donnees variees, et un import complet.
--
-- Signatures, SECURITY INVOKER ou DEFINER, search_path et droits inchanges (CREATE OR
-- REPLACE conserve ceux de 20260905160000 et 20260916140000). Les tables lues sont les
-- memes, sous les memes regles d'acces.

create or replace function public.visibility_hidden_fields(p_version uuid, p_data jsonb)
returns text[] language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_rules         jsonb[];
  v_rule          jsonb;
  v_hidden        text[] := '{}';
  v_driver_key    text;
  v_driver        jsonb;
  v_changed       boolean := true;
  v_passes        int := 0;
  -- Cibles de chaque règle, calculées une fois : toutes les cibles à la suite dans
  -- v_all_targets, la règle i occupant v_first[i] .. v_first[i] + v_count[i] - 1.
  v_all_targets   text[] := '{}';
  v_first         int[] := '{}';
  v_count         int[] := '{}';
  v_rule_count    int;
  i               int;
  j               int;
  -- Condition de la règle courante, évaluée au plus une fois par règle et par passe.
  v_evaluated     boolean;
  v_fails         boolean;
  -- Chaque clé utile (cible ou pilote) reçoit un numéro, et v_is_hidden[numéro] dit si
  -- elle figure déjà dans v_hidden : test et ajout en temps constant.
  v_target_ids    int[];
  v_driver_ids    int[];
  v_is_hidden     boolean[];
  v_key_count     int;
  -- Règles à revoir à la passe suivante, par numéro dans v_rules.
  v_pending       int[];
  v_next          int[];
begin
  if p_version is null then return v_hidden; end if;

  select coalesce(array_agg(vr.rule), '{}'::jsonb[]) into v_rules
    from public.validation_rule vr
   where vr.template_version_id = p_version
     and vr.rule ? 'if' and vr.rule ? 'then'
     and (vr.rule -> 'then' ->> 'operator') = 'visible'
     and (vr.rule -> 'if' ->> 'field') is not null
     and (
       (vr.rule -> 'then' ->> 'field') is not null
       or (vr.rule -> 'then' ->> 'section') is not null
     );

  v_rule_count := coalesce(array_length(v_rules, 1), 0);
  if v_rule_count = 0 then return v_hidden; end if;

  -- Cibles de toutes les règles en une requête, dans l'ordre de v_rules. Les clés d'un bloc
  -- sont celles de `template_section_field_keys` (le bloc, ses sous-blocs non répétables,
  -- puis les champs rattachés par identifiant ou par clé de section), triées par clé.
  with r as (
    select x.n::int as n,
           x.rule -> 'then' ->> 'field' as field_target,
           x.rule -> 'then' ->> 'section' as section_target
      from unnest(v_rules) with ordinality as x(rule, n)
  ), sections as materialized (
    select s.id, s.section_key, s.parent_section_id, s.is_repeatable
      from public.template_section s
     where s.template_version_id = p_version
  ), fields as materialized (
    select tf.field_key, tf.section_id, tf.section
      from public.template_field tf
     where tf.template_version_id = p_version
  ), members as (
    select r.n, m.id, m.section_key
      from r
      join sections t on t.section_key = r.section_target
      join sections m on m.id = t.id or (m.parent_section_id = t.id and not m.is_repeatable)
     where r.field_target is null
  ), section_targets as (
    select b.n, array_agg(b.field_key order by b.field_key) as targets
      from (
        select members.n, fields.field_key
          from members join fields on fields.section_id = members.id
        union
        select members.n, fields.field_key
          from members join fields on fields.section = members.section_key
      ) b
     group by b.n
  ), per_rule as (
    select r.n,
           case when r.field_target is not null then array[r.field_target]
                else coalesce(st.targets, '{}'::text[]) end as targets
      from r left join section_targets st on st.n = r.n
  ), placed as (
    select per_rule.n, per_rule.targets,
           cardinality(per_rule.targets) as c,
           (coalesce(sum(cardinality(per_rule.targets)) over (
              order by per_rule.n rows between unbounded preceding and 1 preceding), 0) + 1)::int as f
      from per_rule
  )
  select array_agg(placed.f order by placed.n),
         array_agg(placed.c order by placed.n),
         coalesce((select array_agg(u.t order by p2.n, u.o)
                     from placed p2 cross join lateral unnest(p2.targets) with ordinality as u(t, o)),
                  '{}'::text[])
    into v_first, v_count, v_all_targets
    from placed;

  with keys as (
    select k.key, (row_number() over (order by k.key))::int as id
      from (select unnest(v_all_targets) as key
            union
            select r.rule -> 'if' ->> 'field' from unnest(v_rules) r(rule)) k
  ), ids as (
    select coalesce(jsonb_object_agg(keys.key, keys.id), '{}'::jsonb) as m, count(*)::int as n from keys
  )
  select coalesce((select array_agg((ids.m ->> t.key)::int order by t.o)
                     from unnest(v_all_targets) with ordinality as t(key, o)), '{}'::int[]),
         (select array_agg((ids.m ->> (r.rule -> 'if' ->> 'field'))::int order by r.o)
            from unnest(v_rules) with ordinality as r(rule, o)),
         ids.n
    into v_target_ids, v_driver_ids, v_key_count
    from ids;
  v_is_hidden := array_fill(false, array[greatest(v_key_count, 1)]);

  v_pending := array(select generate_series(1, v_rule_count));

  -- Première passe : toutes les règles, dans l'ordre. Une règle dont la condition échoue
  -- masque toutes ses cibles d'un coup, et une règle dont toutes les cibles sont déjà
  -- masquées ne peut plus rien ajouter : seules les règles satisfaites restent à revoir.
  -- Une règle satisfaite ne change d'avis que si son pilote devient masqué ; les passes
  -- suivantes ne revoient donc qu'elles, dans le même ordre, ce qui ajoute les mêmes clés
  -- dans le même ordre que l'évaluation complète de chaque règle à chaque passe.
  while v_changed and v_passes < v_rule_count + 1 loop
    v_changed := false;
    v_passes := v_passes + 1;
    v_next := '{}';

    foreach i in array v_pending loop
      v_rule := v_rules[i];
      v_driver_key := v_rule -> 'if' ->> 'field';
      -- Après la première passe, une règle revue dont le pilote reste visible donnerait le
      -- même résultat (fonctions immuables, même valeur) : elle reste en attente.
      if v_passes > 1 and not v_is_hidden[v_driver_ids[i]] then
        v_next := array_append(v_next, i);
        continue;
      end if;
      -- Un pilote masqué vaut absent : c'est le terme de cascade du point fixe.
      v_driver := case when v_is_hidden[v_driver_ids[i]] then null else p_data -> v_driver_key end;
      v_evaluated := false;
      v_fails := false;

      for j in v_first[i] .. v_first[i] + v_count[i] - 1 loop
        continue when v_is_hidden[v_target_ids[j]];
        if not v_evaluated then
          -- Les deux tests restent séparés : l'opérateur ne doit jamais recevoir un JSON
          -- absent et tenter de le convertir implicitement en chaîne.
          v_fails := not public.rule_value_present(v_driver)
             or not public.rule_apply_op(v_rule -> 'if' ->> 'operator', v_driver, v_rule -> 'if' -> 'value');
          v_evaluated := true;
        end if;
        if v_fails then
          v_hidden := array_append(v_hidden, v_all_targets[j]);
          v_is_hidden[v_target_ids[j]] := true;
          v_changed := true;
        end if;
      end loop;
      -- Satisfaite avec au moins une cible visible : à revoir si son pilote se masque.
      if v_evaluated and not v_fails then
        v_next := array_append(v_next, i);
      end if;
    end loop;
    v_pending := v_next;
  end loop;

  return v_hidden;
end $$;

create or replace function public.assert_block_hidden_values(
  p_version uuid,
  p_scope text,
  p_data jsonb
) returns void
language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_hidden text[];
  v_driver_key text;
  v_driver jsonb;
  block_rule record;
  f record;
begin
  if p_data is null then return; end if;
  if not exists (
    select 1 from public.validation_rule
     where template_version_id = p_version
       and rule ? 'if' and rule ? 'then'
       and rule -> 'then' ? 'section'
       and (rule -> 'then' ->> 'operator') = 'visible'
  ) then
    return;
  end if;

  v_hidden := public.visibility_hidden_fields(p_version, p_data);
  -- Au point fixe, chaque variable d'un bloc masqué figure dans v_hidden. Sans aucune
  -- valeur non nulle parmi les champs masqués, la boucle ci-dessous ne peut rien refuser.
  -- Seule exception : une règle de bloc sans pilote, ou qui cible aussi une variable, que
  -- `visibility_hidden_fields` ignore ou réduit à la variable ; elle garde le parcours.
  if jsonb_typeof(p_data) = 'object'
     and not exists (
       select 1
         from jsonb_each(p_data) d
        where d.value <> 'null'::jsonb
          and d.key = any(v_hidden)
     )
     and not exists (
       select 1 from public.validation_rule
        where template_version_id = p_version
          and rule ? 'if' and rule ? 'then'
          and (rule -> 'then' ->> 'section') is not null
          and (rule -> 'then' ->> 'operator') = 'visible'
          and ((rule -> 'if' ->> 'field') is null or (rule -> 'then' ->> 'field') is not null)
     ) then
    return;
  end if;

  for block_rule in
    select rule
      from public.validation_rule
     where template_version_id = p_version
       and rule ? 'if' and rule ? 'then'
       and (rule -> 'then' ->> 'section') is not null
       and (rule -> 'then' ->> 'operator') = 'visible'
  loop
    v_driver_key := block_rule.rule -> 'if' ->> 'field';
    v_driver := case when v_driver_key = any(v_hidden) then null else p_data -> v_driver_key end;
    -- Une condition non vérifiable ou fausse masque le bloc. Les champs masqués par une
    -- règle de champ seule ne passent pas ici si le bloc est lui-même visible.
    if not public.rule_value_present(v_driver)
       or not public.rule_apply_op(
         block_rule.rule -> 'if' ->> 'operator',
         v_driver,
         block_rule.rule -> 'if' -> 'value'
       ) then
      for f in
        select tf.field_key
          from public.template_section_field_keys(
            p_version, block_rule.rule -> 'then' ->> 'section'
          ) sf
          join public.template_field tf
            on tf.template_version_id = p_version and tf.field_key = sf.field_key
         where tf.scope = p_scope
           -- Un code de valeur manquante est une saisie volontaire : il doit être annoncé
           -- puis refusé sous un bloc masqué exactement comme une valeur ordinaire.
           and p_data ? tf.field_key
           and (p_data -> tf.field_key) <> 'null'::jsonb
      loop
        raise exception using
          errcode = 'P0001',
          message = 'Une valeur appartient a un bloc masque : actualisez l’application avant de reprendre l’enregistrement.',
          detail = jsonb_build_object(
            'code', 'block_hidden_value',
            'field', f.field_key,
            'section', block_rule.rule -> 'then' ->> 'section',
            'action', 'refresh_required'
          )::text,
          hint = 'refresh_required';
      end loop;
    end if;
  end loop;
end $$;

create or replace function public.form_record_assert_known_data(
  p_historical_version uuid,
  p_active_version uuid,
  p_scope text,
  p_data jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_bad record;
begin
  if p_data is null then return; end if;
  -- Même contrôle que la boucle clé par clé, en une requête : la première clé fautive dans
  -- l'ordre de `jsonb_object_keys`, avec les mêmes tests dans le même ordre pour elle.
  select h.id as historical_id, h.scope as historical_scope,
         a.id as active_id, a.scope as active_scope
    into v_bad
    from jsonb_object_keys(p_data) with ordinality as k(key, o)
    left join public.template_field h
      on h.template_version_id = p_historical_version and h.field_key = k.key
    left join public.template_field a
      on a.template_version_id = p_active_version and a.field_key = k.key
   where (h.id is not null and h.scope <> p_scope)
      or (a.id is not null and a.scope <> p_scope)
      or (h.id is null and a.id is null)
   order by k.o
   limit 1;
  if not found then return; end if;

  if v_bad.historical_id is not null and v_bad.historical_scope <> p_scope then
    perform public.form_record_error('FORM_SCOPE_INCOMPATIBLE', 'historical_scope');
  end if;
  if v_bad.active_id is not null and v_bad.active_scope <> p_scope then
    perform public.form_record_error('FORM_SCOPE_INCOMPATIBLE', 'active_scope');
  end if;
  -- Le mot "inconnu" conserve la forme attendue par les anciens clients,
  -- sans renvoyer la cle ou une valeur clinique dans le detail.
  raise exception using
    errcode = 'P0001',
    message = 'FORM_FIELD_UNKNOWN : champ inconnu',
    detail = jsonb_build_object('code', 'FORM_FIELD_UNKNOWN', 'reason', 'field_not_in_definition')::text;
end
$$;

create or replace function public.form_record_assert_no_changed_hidden_values(
  p_active_version uuid,
  p_scope text,
  p_old jsonb,
  p_new jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_hidden text[];
  v_key text;
  v_code text := 'block_hidden_value';
begin
  if p_new is null or p_new is not distinct from p_old then return; end if;
  -- Seule une valeur non nulle réécrite peut être refusée ci-dessous. Sans aucune, le calcul
  -- des champs masqués est inutile : c'est le cas d'une mise à jour qui ne touche pas aux
  -- données (date d'inclusion, statut, suppression logique).
  if jsonb_typeof(p_new) = 'object' and not exists (
    select 1
      from jsonb_each(p_new) n
     where n.value <> 'null'::jsonb
       and (coalesce(p_old, '{}'::jsonb) -> n.key) is distinct from n.value
  ) then
    return;
  end if;

  v_hidden := coalesce(public.visibility_hidden_fields(p_active_version, p_new), '{}');
  if coalesce(array_length(v_hidden, 1), 0) = 0 then return; end if;

  for v_key in
    select jsonb_object_keys(p_new)
  loop
    continue when not (v_key = any(v_hidden));
    continue when not (p_new ? v_key);
    continue when (p_new -> v_key) = 'null'::jsonb;
    continue when (coalesce(p_old, '{}'::jsonb) -> v_key) is not distinct from (p_new -> v_key);

    if exists (
      select 1
        from public.validation_rule r
       where r.template_version_id = p_active_version
         and r.rule -> 'if' ->> 'operator' = 'contains_any'
         and r.rule -> 'then' ->> 'operator' = 'visible'
         and r.rule -> 'then' ->> 'field' = v_key
    ) then
      v_code := 'contains_any_hidden_value';
    else
      v_code := 'block_hidden_value';
    end if;

    raise exception using
      errcode = 'P0001',
      message = case when v_code = 'contains_any_hidden_value'
        then 'Variable masquee : actualisez l’application avant de reprendre l’enregistrement.'
        else 'Une valeur appartient a un bloc masque : actualisez l’application avant de reprendre l’enregistrement.'
      end,
      detail = jsonb_build_object(
        'code', v_code,
        'action', 'refresh_required'
      )::text,
      hint = 'refresh_required';
  end loop;
end
$$;
