-- Lecture d'une feuille papier DANS LA SAISIE (spec « dossier papier vers fiche », parcours
-- direct). La personne qui saisit une fiche (patient ou rencontre) photographie la feuille
-- MedData imprimee avec ses reperes ; son navigateur redresse la photo et decoupe les zones de
-- reponse des champs de son ecran ; la fonction `read-paper-form` les fait lire et enregistre ici
-- des PROPOSITIONS. Aucun curateur : la meme personne confirme chaque valeur, champ par champ.
--
--   * aucune ecriture en zone analytique : une valeur confirmee entre dans le formulaire local,
--     puis l'enregistrement habituel (create_patient, create_encounter...) controle tout ;
--   * la photo ne quitte pas l'appareil et n'est stockee nulle part : seules les decoupes partent
--     au fournisseur, et seul le texte lu est garde ici pour la provenance ;
--   * les propositions ne s'ecrivent que par `record_paper_entry_reading`, reservee au service ;
--   * seule la personne qui a lu les voit et note sa decision (acceptee, corrigee, ecartee),
--     tant qu'elle garde le droit de saisir dans la base ;
--   * apres l'enregistrement de la fiche, la lecture y est rattachee (`link_paper_entry_reading`) :
--     on sait alors, champ par champ, d'ou vient la valeur (regle 6). Les decisions sont figees.
-- Migration additive : aucune table, fonction ou politique existante n'est modifiee.

create table public.paper_entry_reading (
  id uuid primary key default gen_random_uuid(),
  base_id uuid not null references public.base(id) on delete cascade,
  template_version_id uuid not null references public.template_version(id) on delete restrict,
  -- Ecran de saisie : fiche patient (donnees permanentes) ou rencontre.
  scope text not null check (scope in ('patient', 'encounter')),
  page smallint not null check (page between 1 and 25),
  layout jsonb not null check (jsonb_typeof(layout) = 'object' and pg_column_size(layout) <= 1024),
  homography jsonb not null check (jsonb_typeof(homography) = 'array' and jsonb_array_length(homography) = 9),
  reprojection_mm numeric(6, 3) not null check (reprojection_mm >= 0 and reprojection_mm <= 1.5),
  provider text not null check (provider ~ '^[a-z0-9_-]{1,40}$'),
  model text not null check (char_length(model) between 1 and 100),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Fiche enregistree a partir de cette lecture (patient ou rencontre selon `scope`).
  record_id uuid,
  linked_at timestamptz,
  constraint paper_entry_reading_link_complete check ((record_id is null) = (linked_at is null))
);
create index paper_entry_reading_base_idx on public.paper_entry_reading(base_id);
create index paper_entry_reading_creator_idx on public.paper_entry_reading(created_by, created_at desc);
create index paper_entry_reading_record_idx on public.paper_entry_reading(record_id) where record_id is not null;

create table public.paper_entry_proposal (
  id uuid primary key default gen_random_uuid(),
  reading_id uuid not null references public.paper_entry_reading(id) on delete cascade,
  field_key text not null check (char_length(field_key) between 1 and 100),
  -- Memes issues que la curation : proposed (deux lectures concordantes et valides), blank
  -- (zone vide), none (rien n'est propose, le motif le dit).
  outcome text not null check (outcome in ('proposed', 'blank', 'none')),
  value jsonb check (value is null or pg_column_size(value) <= 4096),
  reason text check (reason is null or reason ~ '^[a-z_]{1,40}$'),
  read_text text check (read_text is null or char_length(read_text) <= 500),
  review_status text not null default 'pending'
    check (review_status in ('pending', 'accepted', 'corrected', 'dismissed')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint paper_entry_proposal_value_matches_outcome check ((outcome = 'proposed') = (value is not null)),
  constraint paper_entry_proposal_review_matches_outcome
    check (outcome = 'proposed' or review_status in ('pending', 'dismissed')),
  constraint paper_entry_proposal_unique_field unique (reading_id, field_key)
);
create index paper_entry_proposal_reading_idx on public.paper_entry_proposal(reading_id);

alter table public.paper_entry_reading enable row level security;
alter table public.paper_entry_proposal enable row level security;
revoke all on table public.paper_entry_reading, public.paper_entry_proposal from public, anon, authenticated;
grant select on table public.paper_entry_reading, public.paper_entry_proposal to authenticated;
grant select, insert, update, delete on table public.paper_entry_reading, public.paper_entry_proposal to service_role;

-- Lecture : la personne qui a lu, tant qu'elle peut saisir dans la base. Aucune politique
-- d'ecriture : les ecritures passent par les fonctions ci-dessous.
create policy paper_entry_reading_select on public.paper_entry_reading
  for select to authenticated
  using (created_by = (select auth.uid()) and public.can_create_structured_data(base_id));
create policy paper_entry_proposal_select on public.paper_entry_proposal
  for select to authenticated
  using (exists (
    select 1 from public.paper_entry_reading r
     where r.id = reading_id and r.created_by = (select auth.uid()) and public.can_create_structured_data(r.base_id)
  ));

-- Contexte d'une lecture, verifie sous l'identite de l'appelant avant tout appel au fournisseur :
-- droit de saisir dans la base, et version du formulaire de l'ecran egale a la version courante.
create or replace function public.paper_entry_context(p_base_id uuid, p_template_version_id uuid)
returns table(outcome text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_current uuid;
begin
  if auth.uid() is null or p_base_id is null or not public.can_create_structured_data(p_base_id) then
    return query select 'forbidden'::text;
    return;
  end if;
  select b.current_template_version_id into v_current from public.base b where b.id = p_base_id;
  if v_current is null then
    return query select 'no_template'::text;
    return;
  end if;
  if v_current is distinct from p_template_version_id then
    return query select 'version_changed'::text;
    return;
  end if;
  return query select 'ok'::text;
end
$$;
revoke all on function public.paper_entry_context(uuid, uuid) from public, anon, authenticated;
grant execute on function public.paper_entry_context(uuid, uuid) to authenticated;

-- Enregistrement d'une lecture et de ses propositions, par la fonction serveur uniquement. Le
-- droit de saisie de l'acteur transmis est REFAIT ici (role, base active, acces non revoque) :
-- le contexte l'a deja verifie sous son jeton quelques secondes plus tot.
create or replace function public.record_paper_entry_reading(
  p_actor_id uuid,
  p_base_id uuid,
  p_template_version_id uuid,
  p_scope text,
  p_page integer,
  p_layout jsonb,
  p_homography jsonb,
  p_reprojection_mm numeric,
  p_provider text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_proposals jsonb
)
returns table(outcome text, reading_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text;
  v_current uuid;
  v_reading uuid;
  v_item jsonb;
  v_outcome text;
begin
  if current_user not in ('postgres', 'service_role') then
    raise exception 'Enregistrement de lecture reserve au service';
  end if;
  select p.global_role into v_role from public.profiles p where p.id = p_actor_id;
  if p_actor_id is null or v_role is null or v_role not in ('medecin', 'saisisseur')
     or (v_role = 'saisisseur' and not exists (
       select 1 from public.mission_account_credential c where c.user_id = p_actor_id and c.status = 'active'
     ))
     or not exists (
       select 1 from public.base b
        where b.id = p_base_id and b.deleted_at is null
          and (
            b.owner_user_id = p_actor_id
            or exists (
              select 1 from public.base_access a
               where a.base_id = b.id and a.user_id = p_actor_id and a.revoked_at is null
                 and (a.expires_at is null or a.expires_at > now())
                 and (a.can_create_structured_data or a.can_edit_structured_data)
            )
          )
     ) then
    return query select 'forbidden'::text, null::uuid;
    return;
  end if;
  select b.current_template_version_id into v_current from public.base b where b.id = p_base_id;
  if v_current is null or v_current is distinct from p_template_version_id then
    return query select 'version_changed'::text, null::uuid;
    return;
  end if;
  if p_scope is null or p_scope not in ('patient', 'encounter')
     or jsonb_typeof(p_proposals) is distinct from 'array'
     or jsonb_array_length(p_proposals) = 0 or jsonb_array_length(p_proposals) > 200 then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  -- Chaque cle doit exister dans la version, avec la portee de l'ecran.
  if exists (
    select 1 from jsonb_array_elements(p_proposals) e
     where jsonb_typeof(e) <> 'object'
        or not exists (
          select 1 from public.template_field f
           where f.template_version_id = p_template_version_id
             and f.field_key = e->>'field_key'
             and f.scope = p_scope
        )
  ) then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  insert into public.paper_entry_reading(
    base_id, template_version_id, scope, page, layout, homography, reprojection_mm, provider, model,
    input_tokens, output_tokens, created_by
  ) values (
    p_base_id, p_template_version_id, p_scope, p_page, p_layout, p_homography, p_reprojection_mm, p_provider, p_model,
    greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0), p_actor_id
  ) returning id into v_reading;

  for v_item in select e from jsonb_array_elements(p_proposals) e loop
    v_outcome := v_item->>'outcome';
    insert into public.paper_entry_proposal(reading_id, field_key, outcome, value, reason, read_text)
    values (
      v_reading, v_item->>'field_key', v_outcome,
      case when v_outcome = 'proposed' then v_item->'value' else null end,
      nullif(v_item->>'reason', ''),
      left(nullif(v_item->>'read_text', ''), 500)
    );
  end loop;
  return query select 'ok'::text, v_reading;
end
$$;
revoke all on function public.record_paper_entry_reading(uuid, uuid, uuid, text, integer, jsonb, jsonb, numeric, text, text, integer, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_paper_entry_reading(uuid, uuid, uuid, text, integer, jsonb, jsonb, numeric, text, text, integer, integer, jsonb)
  to service_role;

-- Decision de la personne qui a lu, sur les propositions d'UNE de ses lectures pas encore
-- rattachees a une fiche. Rien n'est ecrit dans une fiche : la valeur confirmee entre par
-- l'enregistrement habituel du formulaire.
create or replace function public.review_paper_entry_proposals(p_reading_id uuid, p_reviews jsonb)
returns table(outcome text, updated integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reading public.paper_entry_reading;
  v_count integer;
begin
  select r.* into v_reading from public.paper_entry_reading r where r.id = p_reading_id for update;
  if v_uid is null or not found or v_reading.created_by is distinct from v_uid
     or not public.can_create_structured_data(v_reading.base_id) then
    return query select 'forbidden'::text, 0;
    return;
  end if;
  if v_reading.record_id is not null then
    return query select 'linked'::text, 0;
    return;
  end if;
  if jsonb_typeof(p_reviews) is distinct from 'array' or jsonb_array_length(p_reviews) > 500
     or exists (
       select 1 from jsonb_array_elements(p_reviews) e
        where jsonb_typeof(e) <> 'object'
           or coalesce(e->>'status', '') not in ('pending', 'accepted', 'corrected', 'dismissed')
           or coalesce(e->>'id', '') !~ '^[0-9a-fA-F-]{36}$'
           or not exists (
             select 1 from public.paper_entry_proposal p
              where p.id = (e->>'id')::uuid and p.reading_id = p_reading_id
                and (p.outcome = 'proposed' or e->>'status' in ('pending', 'dismissed'))
           )
     ) then
    return query select 'invalid'::text, 0;
    return;
  end if;

  update public.paper_entry_proposal p
     set review_status = e.status,
         reviewed_at = case when e.status = 'pending' then null else now() end
    from (
      select distinct on ((x->>'id')::uuid) (x->>'id')::uuid as id, x->>'status' as status
        from jsonb_array_elements(p_reviews) x
    ) e
   where p.id = e.id and p.reading_id = p_reading_id and p.review_status is distinct from e.status;
  get diagnostics v_count = row_count;
  return query select 'ok'::text, v_count;
end
$$;
revoke all on function public.review_paper_entry_proposals(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.review_paper_entry_proposals(uuid, jsonb) to authenticated;

-- Rattache des lectures a la fiche qui vient d'etre enregistree depuis le meme ecran. La fiche
-- doit appartenir a la base de la lecture, avoir la portee de la lecture et avoir ete creee par
-- l'appelant. Idempotent : une lecture deja rattachee a cette fiche est ignoree ; rattachee a
-- une autre, l'ensemble est refuse.
create or replace function public.link_paper_entry_reading(p_reading_ids uuid[], p_record_id uuid)
returns table(outcome text, linked integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_reading public.paper_entry_reading;
  v_count integer := 0;
  v_ids uuid[];
begin
  if v_uid is null or p_record_id is null or p_reading_ids is null
     or cardinality(p_reading_ids) = 0 or cardinality(p_reading_ids) > 50 then
    return query select 'invalid'::text, 0;
    return;
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_reading_ids) x where x is not null;
  if v_ids is null or cardinality(v_ids) <> (select count(*) from public.paper_entry_reading r where r.id = any(v_ids)) then
    return query select 'forbidden'::text, 0;
    return;
  end if;
  for v_reading in
    select r.* from public.paper_entry_reading r where r.id = any(v_ids) order by r.id for update
  loop
    if v_reading.created_by is distinct from v_uid or not public.can_create_structured_data(v_reading.base_id) then
      return query select 'forbidden'::text, 0;
      return;
    end if;
    if v_reading.record_id is not null and v_reading.record_id is distinct from p_record_id then
      return query select 'already_linked'::text, 0;
      return;
    end if;
    if v_reading.scope = 'patient' and not exists (
      select 1 from public.patient p
       where p.id = p_record_id and p.base_id = v_reading.base_id and p.deleted_at is null and p.created_by = v_uid
    ) then
      return query select 'record_unavailable'::text, 0;
      return;
    end if;
    if v_reading.scope = 'encounter' and not exists (
      select 1 from public.encounter e join public.patient p on p.id = e.patient_id
       where e.id = p_record_id and p.base_id = v_reading.base_id and e.deleted_at is null and e.created_by = v_uid
    ) then
      return query select 'record_unavailable'::text, 0;
      return;
    end if;
  end loop;

  update public.paper_entry_reading r
     set record_id = p_record_id, linked_at = now()
   where r.id = any(v_ids) and r.record_id is null;
  get diagnostics v_count = row_count;
  return query select 'ok'::text, v_count;
end
$$;
revoke all on function public.link_paper_entry_reading(uuid[], uuid) from public, anon, authenticated;
grant execute on function public.link_paper_entry_reading(uuid[], uuid) to authenticated;
