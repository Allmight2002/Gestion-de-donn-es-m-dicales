-- L34 — Filtre d'une variable Diagnostic a valeur unique.
--
-- Defaut anterieur a la famille L20-L26 : `jsonb_matches` comparait « p_data ->> field ».
-- Une variable Diagnostic a valeur unique enregistre un couple {code, label} ; `->>` en rend la
-- representation JSON complete, si bien que « est » et « figure dans » ne retenaient jamais
-- personne et que « n'est pas » retenait TOUT LE MONDE, y compris les patients portant le
-- diagnostic a exclure.
--
-- Decision du porteur (2026-12-16) : corriger `eq`, `neq` et `in` EN PLACE (voie A). Aucune
-- definition de filtre enregistree ne change de forme. Une cohorte DYNAMIQUE existante qui
-- portait sur une variable Diagnostic voit sa population changer : elle etait fausse. Une
-- cohorte FIGEE ne bouge pas, ses membres etant enregistres et non recalcules.
--
-- Regles :
--   * valeur objet portant une cle « code » texte : `eq`, `neq` et `in` comparent ce code ;
--   * tout autre objet -- code de donnee manquante {"__missing__": ...} ou texte non code --
--     ne correspond a AUCUNE de ces trois comparaisons : une fiche « non fait » n'est pas une
--     fiche qui porte un autre diagnostic ;
--   * une valeur scalaire ou une cle absente garde exactement le comportement precedent ;
--   * `has_any`/`has_none` (listes) et les operateurs d'ordre sont inchanges.
--
-- Migration additive : la definition precedente (20260818045033) n'est pas modifiee. Le
-- `search_path` pose par 20260714213326 est repris ici, `create or replace` le remplacant.

create or replace function public.jsonb_matches(p_data jsonb, p_conds jsonb) returns boolean
language plpgsql immutable
set search_path = pg_catalog, public, pg_temp
as $$
declare
  c jsonb;
  v_field text;
  v_op text;
  v_value jsonb;
  a text;
  b text;
  c2 text;
  cm int;
  code_found boolean;
  v_code text;
  v_comparable boolean;
begin
  if p_conds is null then return true; end if;
  for c in select * from jsonb_array_elements(p_conds) loop
    v_field := c ->> 'field';
    v_op := c ->> 'op';
    v_value := p_data -> v_field;
    a := p_data ->> v_field;
    b := c ->> 'value';
    -- L34 : ce que `eq`/`neq`/`in` comparent. Un objet n'est comparable que par son code.
    if jsonb_typeof(v_value) = 'object' then
      v_code := case when jsonb_typeof(v_value -> 'code') = 'string' then v_value ->> 'code' end;
      v_comparable := v_code is not null;
    else
      v_code := a;
      v_comparable := true;
    end if;
    if v_op = 'eq' then
      if not v_comparable or v_code is distinct from b then return false; end if;
    elsif v_op = 'neq' then
      if not v_comparable or v_code is not distinct from b then return false; end if;
    elsif v_op = 'in' then
      if not v_comparable or v_code is null
         or v_code not in (select jsonb_array_elements_text(c -> 'value')) then return false; end if;
    elsif v_op in ('has_any', 'has_none') then
      if jsonb_typeof(c -> 'value') is distinct from 'array' then return false; end if;
      code_found := case when jsonb_typeof(v_value) = 'array' then exists (
        select 1
        from jsonb_array_elements(v_value) el(value)
        where jsonb_typeof(el.value) = 'object'
          and jsonb_typeof(el.value -> 'code') = 'string'
          and (el.value ->> 'code') in (select jsonb_array_elements_text(c -> 'value'))
      ) else false end;
      if v_op = 'has_any' and not code_found then return false; end if;
      if v_op = 'has_none' and code_found then return false; end if;
    elsif v_op = 'between' then
      c2 := c ->> 'value2';
      if public.value_cmp(a, b) is null or public.value_cmp(a, b) < 0 or public.value_cmp(a, c2) > 0 then return false; end if;
    else
      cm := public.value_cmp(a, b);
      if cm is null then return false; end if;
      if v_op = 'gt'  and not (cm > 0)  then return false; end if;
      if v_op = 'gte' and not (cm >= 0) then return false; end if;
      if v_op = 'lt'  and not (cm < 0)  then return false; end if;
      if v_op = 'lte' and not (cm <= 0) then return false; end if;
    end if;
  end loop;
  return true;
end $$;
