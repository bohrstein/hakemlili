-- 0028 Import yönetimi: editor bir içe aktarmanın hangi öğeleri getirdiğini görüp — eğer hiçbir öğesi dondurulmuş
-- bir dilimde veya yayınlanmış bir çalışmanın görevinde değilse — tüm içe aktarmayı silebilir. Bir dilim veya çalışma
-- bu içe aktarmanın bir öğesine dayanıyorsa işlem reddedilir; invariantlar bozulmaz.
--
-- Ayrıca console_items, bir içe aktarmanın öğelerini seçmek için optional bir p_import uuid parametresi alır ve her
-- öğe rowu kendi import_id'sini de taşır (UI, item'ları import'una göre süzebilsin diye).

-- 0012'nin console_items'ını atıp, p_import'u tanıyan ve import_id döndüren yeni sürümüyle değiştir.
drop function if exists public.console_items(uuid, text, integer);

create or replace function public.console_items(p_dataset uuid, p_after text, p_limit integer, p_import uuid default null) returns jsonb
language sql stable set search_path = ''
as $$
  select coalesce(jsonb_agg(row order by row ->> 'id'), '[]'::jsonb)
  from (
    select jsonb_build_object(
      'id', i.external_id, 'case', i.case_key, 'variant', i.variant, 'fields', i.fields,
      'import_id', i.import_id,
      'parts', coalesce((
        select jsonb_agg(jsonb_build_object('slot', p.slot, 'position', p.position, 'role', p.role, 'modality', p.modality,
          'storage_key', p.storage_key, 'source', p.connection_id, 'text', p.text_content, 'format', p.text_format, 'mime', p.mime) order by p.slot desc, p.position)
        from public.item_parts p where p.item_id = i.id
      ), '[]'::jsonb)
    ) as row
    from public.items i
    where i.dataset_id = p_dataset
      and (p_after is null or i.external_id > p_after)
      and (p_import is null or i.import_id = p_import)
    order by i.external_id
    limit least(greatest(coalesce(p_limit, 20), 1), 50)
  ) page
$$;

-- An editor removes an import that no slice or study depends on. Only items the import brought and the import row
-- itself are deleted; the import's share of other members stays as it was.
create or replace function public.console_import_remove(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_org uuid;
  v_dataset uuid;
begin
  select i.org_id, i.dataset_id into v_org, v_dataset from public.imports i where i.id = p_id;
  if v_org is null then
    raise exception 'no such import' using errcode = 'P0002';
  end if;
  if not private.has_role(v_org, 'editor') then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.items it
    where it.import_id = p_id
    and (
      exists (select 1 from public.slice_items si where si.item_id = it.id)
      or exists (select 1 from public.task_items ti where ti.item_id = it.id)
    )
  ) then
    raise exception 'import in use' using errcode = '55006';
  end if;
  delete from public.items where import_id = p_id;
  delete from public.imports where id = p_id;
  perform private.audit(v_org, 'import.removed', p_id::text, jsonb_build_object('dataset', v_dataset));
end $$;

-- ── grants ───────────────────────────────────────────────────────────────────────────────────────────────────────────

revoke execute on function public.console_items(uuid, text, integer, uuid) from public, anon, authenticated;
revoke execute on function public.console_import_remove(uuid) from public, anon, authenticated;
grant execute on function public.console_items(uuid, text, integer, uuid) to authenticated;
grant execute on function public.console_import_remove(uuid) to authenticated;
