-- Default file editing discipline: locate/read/patch small regions and keep whole-file
-- bytes inside the storage layer unless the user explicitly asks for full-file work.

create or replace function public.veyr_commit_library_text_patch(
  p_file_id uuid,
  p_expected_updated_at timestamptz,
  p_size_bytes bigint,
  p_etag text default null,
  p_source_modified_at timestamptz default null,
  p_user_id uuid default null
)
returns table (
  file_id uuid,
  parse_job_id uuid,
  updated_at timestamptz,
  parse_status text
)
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  owner_id uuid;
  target public.veyr_library_files%rowtype;
  v_job_id uuid;
begin
  owner_id := case when auth.role() = 'service_role' then p_user_id else auth.uid() end;
  if owner_id is null then
    raise exception 'Sign in required' using errcode = '42501';
  end if;
  if p_size_bytes is null or p_size_bytes < 0 then
    raise exception 'size must be non-negative' using errcode = '22023';
  end if;

  select * into target
  from public.veyr_library_files f
  where f.user_id = owner_id and f.id = p_file_id
  for update;

  if not found then
    raise exception 'Library file not found' using errcode = 'P0002';
  end if;

  if p_expected_updated_at is not null and target.updated_at is distinct from p_expected_updated_at then
    raise exception 'Library file changed while patching; locate the target again'
      using errcode = '40001';
  end if;

  delete from public.veyr_library_chunks c
  where c.user_id = owner_id and c.file_id = target.id;

  update public.veyr_parse_jobs j
  set status = 'cancelled',
      finished_at = now(),
      last_error = 'Superseded by a local text patch'
  where j.user_id = owner_id
    and j.file_id = target.id
    and j.status = any(array['queued'::text, 'running'::text, 'paused'::text]);

  update public.veyr_library_files f
  set size_bytes = p_size_bytes,
      etag = p_etag,
      source_modified_at = p_source_modified_at,
      sha256 = null,
      parser_version = null,
      parse_status = case
        when lower(coalesce(f.parser, '')) = any(array['text'::text, 'markdown'::text]) then 'pending'
        else f.parse_status
      end,
      updated_at = now()
  where f.user_id = owner_id and f.id = target.id
  returning * into target;

  if lower(coalesce(target.parser, '')) = any(array['text'::text, 'markdown'::text]) then
    insert into public.veyr_parse_jobs (
      user_id, file_id, parser, status, metadata
    ) values (
      owner_id,
      target.id,
      target.parser,
      'queued',
      jsonb_build_object(
        'storage_provider', target.storage_provider,
        'storage_bucket', target.storage_bucket,
        'storage_path', target.storage_path,
        'reason', 'partial_text_patch'
      )
    )
    returning id into v_job_id;
  end if;

  return query
  select target.id, v_job_id, target.updated_at, target.parse_status;
end
$function$;

revoke all on function public.veyr_commit_library_text_patch(uuid, timestamptz, bigint, text, timestamptz, uuid)
  from public, anon;
grant execute on function public.veyr_commit_library_text_patch(uuid, timestamptz, bigint, text, timestamptz, uuid)
  to authenticated, service_role;

do $prompt_migration$
declare
  v_owner record;
  v_name text;
  v_current record;
  v_next_version integer;
  v_marker text := '[VEYR / 局部文件编辑默认]';
  v_appendix text := $appendix$
[VEYR / 局部文件编辑默认]

修改已有文件时，默认采用“定位 → 小范围读取 → 局部修改 → 后台写回”。

- 不因为要改一处内容就顺序读取整份文件，也不默认让模型输出一份完整重写稿。
- 优先用文件列表 / 标签确定目标，再用局部查找、chunk、标题、键名、唯一片段或结构路径定位需要修改的位置。
- 只把完成当前修改所需的片段放进模型上下文。信息不足时逐步扩大邻域，不一次性吞完整文件。
- 写回时优先精确 patch，并做唯一命中、版本和格式校验；未修改区域保持原样。
- 存储层为了定位或写回而读取完整字节，不等于把完整内容交给模型，因此不应产生相应的模型上下文 token。
- 只有咪咪明确要求“阅读全文”“全文检查”“整份重写”“全部输出”等，才把整文件读取或完整生成当作任务本身。
- 二进制或容器格式由相应格式适配器提取可编辑结构；进入可编辑结构后仍遵守同样的局部原则。

[/VEYR / 局部文件编辑默认]
$appendix$;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    foreach v_name in array array['veyr_minimal_core'::text, 'skill_veyr_voice_v4_home'::text]
    loop
      select *
        into v_current
      from public.prompt_templates
      where user_id = v_owner.user_id
        and name = v_name
        and active = true
      order by version desc
      limit 1;

      if found and position(v_marker in v_current.content) = 0 then
        select coalesce(max(version), 0) + 1
          into v_next_version
        from public.prompt_templates
        where user_id = v_owner.user_id
          and name = v_name;

        update public.prompt_templates
        set active = false
        where user_id = v_owner.user_id
          and name = v_name
          and active = true;

        insert into public.prompt_templates(
          user_id, name, category, description, content, version, active
        ) values (
          v_owner.user_id,
          v_current.name,
          v_current.category,
          v_current.description,
          rtrim(v_current.content) || E'\n\n' || trim(v_appendix),
          v_next_version,
          true
        );
      end if;
    end loop;
  end loop;
end
$prompt_migration$;

do $assertions$
declare
  v_owner record;
begin
  for v_owner in
    select distinct user_id
    from public.channel_config
    where channel_name = 'app_chat'
  loop
    if not exists (
      select 1 from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'veyr_minimal_core'
        and active = true
        and content like '%[VEYR / 局部文件编辑默认]%'
        and content like '%定位 → 小范围读取 → 局部修改 → 后台写回%'
    ) then
      raise exception 'Minimal Veyr partial file editing rule missing for owner %', v_owner.user_id;
    end if;
    if not exists (
      select 1 from public.prompt_templates
      where user_id = v_owner.user_id
        and name = 'skill_veyr_voice_v4_home'
        and active = true
        and content like '%[VEYR / 局部文件编辑默认]%'
        and content like '%只有咪咪明确要求%'
    ) then
      raise exception 'V4 partial file editing rule missing for owner %', v_owner.user_id;
    end if;
  end loop;
end
$assertions$;
