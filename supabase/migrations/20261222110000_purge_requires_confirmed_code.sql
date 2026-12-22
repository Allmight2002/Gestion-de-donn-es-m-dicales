-- E7, critère 16 : la suppression définitive exige la recopie du code à cinq caractères.
--
-- Jusqu'ici, seul l'écran Corbeille demandait le code : `prepare_base_purge` (appelée par l'Edge
-- `purge-deleted-base`) ne vérifiait pas qu'un challenge avait été confirmé. Un client qui
-- appelait l'Edge directement pouvait donc purger sans recopier le code.
--
-- Migration additive : la fonction existante est conservée sous un nom interne, non exécutable
-- par les clients, et `prepare_base_purge` garde exactement sa signature et ses résultats. Elle
-- refuse seulement le DÉBUT d'une nouvelle purge (base dans la corbeille, aucune purge en cours)
-- quand le même compte n'a pas confirmé un challenge pour cette base dans les dix dernières
-- minutes, durée de vie d'un challenge. La reprise d'une purge déjà en cours, une purge déjà
-- terminée et les refus existants (propriétaire, base active, conflit) passent inchangés.

alter function public.prepare_base_purge(uuid, uuid) rename to prepare_base_purge_after_confirmation;
revoke all on function public.prepare_base_purge_after_confirmation(uuid, uuid) from public, anon, authenticated;

create or replace function public.prepare_base_purge(p_base_id uuid, p_operation_id uuid)
returns table (
  status                text,
  code                  text,
  operation_id          uuid,
  base_id               uuid,
  manifest              jsonb,
  manifest_hash         text,
  patient_count         integer,
  encounter_count       integer,
  document_count        integer,
  attachment_count      integer,
  export_count          integer,
  storage_object_count  integer
)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_base public.base;
begin
  if v_uid is not null and p_base_id is not null and p_operation_id is not null then
    select b.* into v_base from public.base b where b.id = p_base_id;
    if found
       and v_base.owner_user_id = v_uid
       and v_base.deleted_at is not null
       and v_base.purge_status = 'none'
       and not exists (
         select 1
           from public.base_purge_challenge c
          where c.base_id = p_base_id
            and c.requested_by = v_uid
            and c.consumed_at is not null
            and c.consumed_at >= clock_timestamp() - interval '10 minutes'
       ) then
      status := 'rejected'; code := 'PURGE_CONFIRMATION_REQUIRED'; base_id := p_base_id;
      return next; return;
    end if;
  end if;
  return query select * from public.prepare_base_purge_after_confirmation(p_base_id, p_operation_id);
end
$$;

revoke all on function public.prepare_base_purge(uuid, uuid) from public, anon;
grant execute on function public.prepare_base_purge(uuid, uuid) to authenticated;
