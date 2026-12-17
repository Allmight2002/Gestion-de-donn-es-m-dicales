-- Lecture assistee des formulaires papier (spec dossier papier vers fiche, NUM-1 et NUM-2).
--
-- Le curateur affecte photographie une feuille MedData remplie a la main (parcours A : aucune
-- identite sur la feuille). Le navigateur recale la photo et decoupe une image par champ ; la
-- fonction serveur `read-paper-form` fait lire ces decoupes deux fois, decide champ par champ et
-- enregistre ici des PROPOSITIONS. Elles n'entrent jamais seules dans une fiche :
--   * aucune ecriture dans `curation_draft` ni en zone analytique : le curateur confirme chaque
--     valeur dans son brouillon, puis `finalize_curation_task()` (inchangee) controle tout ;
--   * les propositions ne s'ecrivent que par `record_paper_reading`, reservee au service : un
--     compte ne peut pas faire passer une saisie pour une lecture ;
--   * le curateur affecte les lit et note sa decision (acceptee, corrigee, ecartee) : c'est la
--     provenance champ par champ (regle 6) ; l'acces se referme quand le cas n'est plus en cours.
-- Migration additive : aucune table, fonction ou politique existante n'est modifiee.

create table public.paper_reading (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.curation_task(id) on delete cascade,
  document_id uuid not null references public.raw_document(id) on delete cascade,
  page smallint not null check (page between 1 and 25),
  -- Reglages de mise en page retrouves sur la photo (portee, densite, orientation, langue).
  layout jsonb not null check (jsonb_typeof(layout) = 'object' and pg_column_size(layout) <= 1024),
  -- Passage page (mm) -> photo (px) : permet de redecouper la preuve visuelle sans stocker d'image.
  homography jsonb not null check (jsonb_typeof(homography) = 'array' and jsonb_array_length(homography) = 9),
  reprojection_mm numeric(6, 3) not null check (reprojection_mm >= 0 and reprojection_mm <= 1.5),
  provider text not null check (provider ~ '^[a-z0-9_-]{1,40}$'),
  model text not null check (char_length(model) between 1 and 100),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create index paper_reading_task_idx on public.paper_reading(task_id);
create index paper_reading_document_idx on public.paper_reading(document_id);

create table public.paper_field_proposal (
  id uuid primary key default gen_random_uuid(),
  reading_id uuid not null references public.paper_reading(id) on delete cascade,
  task_id uuid not null references public.curation_task(id) on delete cascade,
  field_key text not null check (char_length(field_key) between 1 and 100),
  -- proposed : les deux lectures concordent sur une valeur valide ; blank : zone laissee vide ;
  -- none : rien n'est propose (desaccord, illisible, hors bornes...), le motif le dit.
  outcome text not null check (outcome in ('proposed', 'blank', 'none')),
  value jsonb check (value is null or pg_column_size(value) <= 4096),
  reason text check (reason is null or reason ~ '^[a-z_]{1,40}$'),
  read_text text check (read_text is null or char_length(read_text) <= 500),
  review_status text not null default 'pending'
    check (review_status in ('pending', 'accepted', 'corrected', 'dismissed')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint paper_field_proposal_value_matches_outcome check ((outcome = 'proposed') = (value is not null)),
  -- Seule une valeur proposee peut etre acceptee ou corrigee.
  constraint paper_field_proposal_review_matches_outcome
    check (outcome = 'proposed' or review_status in ('pending', 'dismissed')),
  constraint paper_field_proposal_unique_field unique (reading_id, field_key)
);
create index paper_field_proposal_task_idx on public.paper_field_proposal(task_id);

alter table public.paper_reading enable row level security;
alter table public.paper_field_proposal enable row level security;
revoke all on table public.paper_reading, public.paper_field_proposal from public, anon, authenticated;
grant select on table public.paper_reading, public.paper_field_proposal to authenticated;
grant select, insert, update, delete on table public.paper_reading, public.paper_field_proposal to service_role;

-- Lecture : le curateur AFFECTE, tant que le cas est en cours. Aucune politique d'ecriture :
-- les ecritures passent par les fonctions ci-dessous.
create policy paper_reading_select on public.paper_reading
  for select to authenticated
  using (public.is_curateur() and public.is_active_assigned_curator(task_id));
create policy paper_field_proposal_select on public.paper_field_proposal
  for select to authenticated
  using (public.is_curateur() and public.is_active_assigned_curator(task_id));

-- Contexte d'une lecture, verifie sous l'identite de l'appelant avant tout appel au fournisseur.
create or replace function public.paper_reading_context(p_task_id uuid, p_document_id uuid)
returns table(outcome text, template_version_id uuid, inspection_status text, mime_type text)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.curation_task;
  v_version uuid;
  v_document public.raw_document;
begin
  if v_uid is null or not public.is_curateur() then
    return query select 'forbidden'::text, null::uuid, null::text, null::text;
    return;
  end if;
  select t.* into v_task from public.curation_task t
   where t.id = p_task_id and t.deleted_at is null and t.assigned_to = v_uid;
  if not found then
    return query select 'forbidden'::text, null::uuid, null::text, null::text;
    return;
  end if;
  if v_task.status <> 'in_progress' then
    return query select 'not_in_progress'::text, null::uuid, null::text, null::text;
    return;
  end if;
  select s.template_version_id into v_version from public.raw_submission s where s.id = v_task.submission_id;
  if v_version is null then
    return query select 'no_template'::text, null::uuid, null::text, null::text;
    return;
  end if;
  select d.* into v_document from public.raw_document d
   where d.id = p_document_id and d.submission_id = v_task.submission_id and d.deleted_at is null;
  if not found then
    return query select 'document_unavailable'::text, null::uuid, null::text, null::text;
    return;
  end if;
  return query select 'ok'::text, v_version, v_document.inspection_status, v_document.mime_type;
end
$$;
revoke all on function public.paper_reading_context(uuid, uuid) from public, anon, authenticated;
grant execute on function public.paper_reading_context(uuid, uuid) to authenticated;

-- Enregistrement d'une lecture et de ses propositions, par la fonction serveur uniquement. Les
-- controles d'affectation sont REFAITS ici pour l'acteur transmis, sous verrou de la tache (meme
-- ordre que la finalisation) : une finalisation concurrente l'emporte proprement.
create or replace function public.record_paper_reading(
  p_actor_id uuid,
  p_task_id uuid,
  p_document_id uuid,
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
  v_task public.curation_task;
  v_version uuid;
  v_reading uuid;
  v_item jsonb;
  v_outcome text;
begin
  if current_user not in ('postgres', 'service_role') then
    raise exception 'Enregistrement de lecture reserve au service';
  end if;
  if p_actor_id is null
     or not exists (select 1 from public.profiles p where p.id = p_actor_id and p.global_role = 'curateur') then
    return query select 'forbidden'::text, null::uuid;
    return;
  end if;
  select t.* into v_task from public.curation_task t where t.id = p_task_id for update;
  if not found or v_task.deleted_at is not null or v_task.assigned_to is distinct from p_actor_id then
    return query select 'forbidden'::text, null::uuid;
    return;
  end if;
  if v_task.status <> 'in_progress' then
    return query select 'not_in_progress'::text, null::uuid;
    return;
  end if;
  if not exists (
    select 1 from public.raw_document d
     where d.id = p_document_id and d.submission_id = v_task.submission_id and d.deleted_at is null
       and d.inspection_status in ('accepted', 'accepted_client')
  ) then
    return query select 'document_unavailable'::text, null::uuid;
    return;
  end if;
  if jsonb_typeof(p_proposals) is distinct from 'array'
     or jsonb_array_length(p_proposals) = 0 or jsonb_array_length(p_proposals) > 200 then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;
  select s.template_version_id into v_version from public.raw_submission s where s.id = v_task.submission_id;
  -- Chaque cle doit exister dans la version du formulaire du cas.
  if exists (
    select 1 from jsonb_array_elements(p_proposals) e
     where jsonb_typeof(e) <> 'object'
        or not exists (
          select 1 from public.template_field f
           where f.template_version_id = v_version and f.field_key = e->>'field_key'
        )
  ) then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  insert into public.paper_reading(
    task_id, document_id, page, layout, homography, reprojection_mm, provider, model,
    input_tokens, output_tokens, created_by
  ) values (
    p_task_id, p_document_id, p_page, p_layout, p_homography, p_reprojection_mm, p_provider, p_model,
    greatest(coalesce(p_input_tokens, 0), 0), greatest(coalesce(p_output_tokens, 0), 0), p_actor_id
  ) returning id into v_reading;

  for v_item in select e from jsonb_array_elements(p_proposals) e loop
    v_outcome := v_item->>'outcome';
    insert into public.paper_field_proposal(reading_id, task_id, field_key, outcome, value, reason, read_text)
    values (
      v_reading, p_task_id, v_item->>'field_key', v_outcome,
      case when v_outcome = 'proposed' then v_item->'value' else null end,
      nullif(v_item->>'reason', ''),
      left(nullif(v_item->>'read_text', ''), 500)
    );
  end loop;
  return query select 'ok'::text, v_reading;
end
$$;
revoke all on function public.record_paper_reading(uuid, uuid, uuid, integer, jsonb, jsonb, numeric, text, text, integer, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.record_paper_reading(uuid, uuid, uuid, integer, jsonb, jsonb, numeric, text, text, integer, integer, jsonb)
  to service_role;

-- Decision du curateur sur des propositions de SON cas en cours. Rien n'est ecrit dans le
-- brouillon : la valeur confirmee y entre par l'enregistrement habituel du curateur.
create or replace function public.review_paper_proposals(p_task_id uuid, p_reviews jsonb)
returns table(outcome text, updated integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.curation_task;
  v_count integer;
begin
  if v_uid is null or not public.is_curateur() then
    return query select 'forbidden'::text, 0;
    return;
  end if;
  select t.* into v_task from public.curation_task t where t.id = p_task_id for update;
  if not found or v_task.deleted_at is not null or v_task.assigned_to is distinct from v_uid then
    return query select 'forbidden'::text, 0;
    return;
  end if;
  if v_task.status <> 'in_progress' then
    return query select 'not_in_progress'::text, 0;
    return;
  end if;
  if jsonb_typeof(p_reviews) is distinct from 'array' or jsonb_array_length(p_reviews) > 500
     or exists (
       select 1 from jsonb_array_elements(p_reviews) e
        where jsonb_typeof(e) <> 'object'
           or coalesce(e->>'status', '') not in ('pending', 'accepted', 'corrected', 'dismissed')
           or coalesce(e->>'id', '') !~ '^[0-9a-fA-F-]{36}$'
           or not exists (
             select 1 from public.paper_field_proposal p
              where p.id = (e->>'id')::uuid and p.task_id = p_task_id
                and (p.outcome = 'proposed' or e->>'status' in ('pending', 'dismissed'))
           )
     ) then
    return query select 'invalid'::text, 0;
    return;
  end if;

  update public.paper_field_proposal p
     set review_status = e.status,
         reviewed_by = case when e.status = 'pending' then null else v_uid end,
         reviewed_at = case when e.status = 'pending' then null else now() end
    from (
      select distinct on ((x->>'id')::uuid) (x->>'id')::uuid as id, x->>'status' as status
        from jsonb_array_elements(p_reviews) x
    ) e
   where p.id = e.id and p.task_id = p_task_id and p.review_status is distinct from e.status;
  get diagnostics v_count = row_count;
  return query select 'ok'::text, v_count;
end
$$;
revoke all on function public.review_paper_proposals(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.review_paper_proposals(uuid, jsonb) to authenticated;
