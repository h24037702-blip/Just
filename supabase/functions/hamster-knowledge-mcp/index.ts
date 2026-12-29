import { z } from 'npm:zod@^4.1.13'
import { clampLimit, errorResult, jsonResult, serveMcp, supabase, USER_ID } from '../_shared/mcp_common.ts'
import {
  STASH_ADDERS,
  STASH_COMMENT_COLUMNS,
  STASH_FOLDER_COLUMNS,
  STASH_ITEM_COLUMNS,
  STASH_STATUSES,
  normalizeStashCommentInput,
  normalizeStashFolderInput,
  normalizeStashItemInput,
} from './stash_contract.ts'

// 学习库（knowledge_folders / learning_nodes / learning_edges 与 /knowledge 页面）已于 2026-09-18 退休：
// 表与页面原样保留、不迁数据，但 MCP 工具已下线（与论坛同一处理方式），日常收纳改走囤粮处 stash_*。

// 囤粮处：学习库退休后的新颊囊。folder_id 为空即「待归仓」；stash_read / stash_update 用 inbox 指代它。
const STASH_ADDER_SCHEMA = z.enum(STASH_ADDERS)
const STASH_STATUS_SCHEMA = z.enum(STASH_STATUSES)
const STASH_METADATA_SCHEMA = z.record(z.string(), z.unknown())
const textResult = (text: string) => ({ content: [{ type: 'text' as const, text }] })
const WIKI_RELATIONSHIP_TAGS = ['关系:红', '关系:绿', '关系:蓝'] as const

const isWikiRelationshipTag = (tag: string) =>
  WIKI_RELATIONSHIP_TAGS.includes(tag as typeof WIKI_RELATIONSHIP_TAGS[number])
const stripWikiRelationshipTags = (tags: string[]) =>
  tags.filter((tag) => !isWikiRelationshipTag(tag))

// 服务器级使用说明：跨工具的共性约定统一放这里，工具描述只写"做什么"。
const KNOWLEDGE_MCP_INSTRUCTIONS = [
  '知识域包括 Wiki、记忆档案 archives 与囤粮处 stash。',
  '写入前先用对应搜索或读取工具查重，已有条目优先原地更新；整体替换字段修改前先读取原值。',
  'Wiki 写入前优先复用现有分类与标签；每条使用少量可复用的人名、概念或主题域标签。人物卡可维护 aliases、machine keys、视觉档案、1 张主视觉与最多 1 张补充视觉；其余图片留在图像库。关系:红 / 绿 / 蓝由专用关系复评流程维护。',
  '囤粮处由格子、条目和留言组成；folder_id 为空进入待归仓。条目可保存链接或文本，重复链接复用已有条目；补充内容用 stash_comment。读过 / 看过 / 用过的条目可将 status 改为 eaten。',
].join('\n')

serveMcp('hamster-knowledge-mcp', (server) => {
  server.registerTool('search_wiki', {
    title: 'Search Wiki',
    description: '按关键词搜索 Wiki；人物卡同时匹配标题、正文、标签、aliases 与 machine keys。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().describe('搜索关键词'),
      limit: z.number().optional().describe('返回数量上限，默认10，最大50'),
    },
  }, async ({ query, limit }) => {
    try {
      const safeLimit = clampLimit(limit, 10, 50)
      const needle = query.trim().toLowerCase()
      const rows: Record<string, unknown>[] = []
      const pageSize = 300
      for (let offset = 0; rows.length < safeLimit; offset += pageSize) {
        const { data, error } = await supabase.from('wiki_entries')
          .select('id,title,content,category,tags,status,entry_type,aliases,machine_keys,primary_asset_id,secondary_asset_id,visual_profile,image_prompt_notes,created_at,updated_at')
          .eq('user_id', USER_ID)
          .order('updated_at', { ascending: false })
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1)
        if (error) return errorResult(error)
        const page = (data ?? []) as Record<string, unknown>[]
        for (const row of page) {
          const values = [row.title, row.content, row.category, row.visual_profile, row.image_prompt_notes]
          const arrays = [row.tags, row.aliases, row.machine_keys]
          if (!needle || values.some(value => typeof value === 'string' && value.toLowerCase().includes(needle))
            || arrays.some(value => Array.isArray(value) && value.some(item => typeof item === 'string' && item.toLowerCase().includes(needle)))) rows.push(row)
          if (rows.length >= safeLimit) break
        }
        if (page.length < pageSize) break
      }
      return jsonResult(rows)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_wiki', {
    title: 'Read Wiki',
    description: '按 entry_ids 精确读取 Wiki 条目及人物卡字段；省略 ID 则读取最近更新条目。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      entry_ids: z.array(z.string().uuid()).min(1).max(100).optional().describe('search_wiki 返回的条目 ID；可批量读取'),
      limit: z.number().optional().describe('没有 entry_ids 时默认20，最大100'),
    },
  }, async ({ entry_ids, limit }) => {
    const query = supabase.from('wiki_entries')
      .select('id,title,content,category,tags,status,entry_type,aliases,machine_keys,primary_asset_id,secondary_asset_id,visual_profile,image_prompt_notes,created_at,updated_at')
      .eq('user_id', USER_ID)
    const ids = entry_ids ? [...new Set(entry_ids)] : null
    const { data, error } = ids
      ? await query.in('id', ids)
      : await query.order('updated_at', { ascending: false }).order('id', { ascending: true }).limit(clampLimit(limit, 20, 100))
    if (error) return errorResult(error)
    if (ids) {
      const byId = new Map((data ?? []).map(row => [row.id, row]))
      return jsonResult(ids.flatMap(id => byId.has(id) ? [byId.get(id)] : []))
    }
    return jsonResult(data)
  })

  server.registerTool('list_wiki_tags', {
    title: 'List Wiki Tags',
    description: '列出 Wiki 现有分类、标签及各自使用次数。',
    annotations: { readOnlyHint: true },
    inputSchema: {},
  }, async () => {
    const { data, error } = await supabase.from('wiki_entries').select('category, tags').eq('user_id', USER_ID)
    if (error) return errorResult(error)
    const categoryCounts = new Map<string, number>()
    const tagCounts = new Map<string, number>()
    for (const row of (data ?? []) as { category: string; tags: string[] | null }[]) {
      categoryCounts.set(row.category, (categoryCounts.get(row.category) ?? 0) + 1)
      for (const tag of row.tags ?? []) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1)
    }
    const sorted = (counts: Map<string, number>) =>
      Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }))
    return jsonResult({ categories: sorted(categoryCounts), tags: sorted(tagCounts) })
  })

  server.registerTool('add_wiki', {
    title: 'Add Wiki Entry',
    description: '新建 Wiki 条目或人物卡。',
    inputSchema: {
      title: z.string().describe('条目标题'),
      content: z.string().describe('条目正文（Markdown）'),
      category: z.string().optional().describe('分类名称，默认「未分类」；优先复用现有分类'),
      tags: z.array(z.string()).optional().describe('普通可见标签数组'),
      status: z.enum(['draft', 'published']).optional().describe('条目状态，默认 draft'),
      entry_type: z.enum(['note', 'person']).optional().describe('普通 Wiki 条目或人物卡，默认 note'),
      aliases: z.array(z.string()).optional().describe('人物别名/常用称呼'),
      machine_keys: z.array(z.string()).optional().describe('模型检索用隐藏 machine keys，不作为普通阅读标签展示'),
      primary_asset_id: z.string().uuid().optional().describe('主视觉 asset id，只允许一张'),
      secondary_asset_id: z.string().uuid().optional().describe('补充视觉/三视图 asset id，最多一张'),
      visual_profile: z.string().optional().describe('人物稳定视觉档案：五官、体态、服装、材质、固定识别特征等'),
      image_prompt_notes: z.string().optional().describe('稳定传给生图模型的补充约束'),
    },
  }, async ({ title, content, category, tags, status, entry_type, aliases, machine_keys, primary_asset_id, secondary_asset_id, visual_profile, image_prompt_notes }) => {
    try {
      if (!title.trim()) return textResult('Error: 条目标题不能为空')
      if (primary_asset_id && secondary_asset_id && primary_asset_id === secondary_asset_id) return textResult('Error: 主视觉与补充视觉不能是同一张图')
      const type = entry_type ?? 'note'
      const { data, error } = await supabase.from('wiki_entries').insert({
        user_id: USER_ID,
        title: title.trim(),
        content,
        category: category?.trim() || '未分类',
        tags: stripWikiRelationshipTags(tags ?? []),
        status: status ?? 'draft',
        entry_type: type,
        aliases: type === 'person' ? (aliases ?? []) : [],
        machine_keys: type === 'person' ? (machine_keys ?? []) : [],
        primary_asset_id: type === 'person' ? (primary_asset_id ?? null) : null,
        secondary_asset_id: type === 'person' ? (secondary_asset_id ?? null) : null,
        visual_profile: type === 'person' ? (visual_profile ?? '') : '',
        image_prompt_notes: type === 'person' ? (image_prompt_notes ?? '') : '',
      }).select('id,title,category,tags,status,entry_type,aliases,machine_keys,primary_asset_id,secondary_asset_id,visual_profile,image_prompt_notes,created_at,updated_at').single()
      if (error) return errorResult(error)
      return textResult(`Wiki 条目已创建: ${JSON.stringify(data)}`)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('open_wiki_relationship_review', {
    title: 'Open Wiki Relationship Review',
    description: '打开一个已知现实人物的关系复评。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      id: z.string().uuid().describe('候选人物 Wiki 条目 UUID'),
    },
  }, async ({ id }) => {
    try {
      const { data, error } = await supabase.from('wiki_entries')
        .select('id,title,content,category,entry_type,aliases,updated_at')
        .eq('user_id', USER_ID)
        .eq('id', id)
        .maybeSingle()
      if (error) return errorResult(error)
      if (!data) return textResult(`Error: 未找到 Wiki 条目: ${id}`)
      if (data.entry_type !== 'person') return textResult('Error: 关系复评只适用于人物卡')

      const excerpt = String(data.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 1200)
      return jsonResult({
        person: {
          id: data.id,
          title: data.title,
          category: data.category,
          aliases: data.aliases ?? [],
          wiki_excerpt: excerpt,
        },
        review_guidance: [
          '你是独立关系观察器。目标是帮助用户理解长期现实社交关系，不替用户作决定，也不把讨论频率当作正面或负面证据。',
          '把当前整段互动和当前谈话里实际出现的证据视为一次完整复评。只判断这一次证据属于 red / green / blue 哪一类，不做从旧状态向某方向推动的计算。',
          'red：当前证据形成明确的警示，显示关系中的危险、不可信、伤害性、操控性或持续越界。',
          'green：当前证据形成明确的正向支持，显示可靠、尊重、互惠、可信或关系质量改善。',
          'blue：证据混合、复杂、情境依赖、信息不足，或更适合继续观察；蓝不是“差一点的绿”，也不是“轻一点的红”。',
          '当前颜色与历史累计票数故意隐藏。不要推测它们，也不要因为想维持旧颜色而改写这一次证据。',
          'Veyr affect / mood / warmth / pleasure / desire / concern 等内部状态只允许决定“什么时候值得复评”，绝对不能作为 red / green / blue 的证据，也不能改变证据权重。关系判断只看可核对的互动行为。',
          '如果证据足够完成复评，下一轮会出现 record_wiki_relationship_vote。一天同一人物最多记录一次。',
        ],
      })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('record_wiki_relationship_vote', {
    title: 'Record Wiki Relationship Vote',
    description: '记录本轮关系复评的 red / green / blue 分类。',
    inputSchema: {
      id: z.string().uuid().describe('刚刚打开复评的人物 Wiki 条目 UUID'),
      vote: z.enum(['red', 'green', 'blue']).describe('当前证据的直接类别'),
    },
  }, async ({ id, vote }) => {
    try {
      const { data, error } = await supabase.rpc('veyr_record_wiki_relationship_vote', {
        p_user_id: USER_ID,
        p_wiki_entry_id: id,
        p_vote: vote,
      })
      if (error) return errorResult(error)
      const row = Array.isArray(data) ? data[0] : data
      if (!row) return textResult('Error: 关系复评没有返回结果')
      return jsonResult(row)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_wiki', {
    title: 'Update Wiki Entry',
    description: '更新 Wiki 条目或人物卡。',
    inputSchema: {
      id: z.string().describe('条目 UUID（用 search_wiki / read_wiki 查询）'),
      title: z.string().optional().describe('新标题'),
      content: z.string().optional().describe('新正文（整体替换）'),
      category: z.string().optional().describe('新分类名称'),
      tags: z.array(z.string()).optional().describe('新普通标签数组（整体替换）；关系档位标签由专用复评工具维护'),
      status: z.enum(['draft', 'published']).optional().describe('新状态'),
      entry_type: z.enum(['note', 'person']).optional().describe('普通 Wiki 条目或人物卡'),
      aliases: z.array(z.string()).optional().describe('人物别名（整体替换）'),
      machine_keys: z.array(z.string()).optional().describe('隐藏 machine keys（整体替换）'),
      primary_asset_id: z.string().uuid().nullable().optional().describe('主视觉 asset id；null 清除'),
      secondary_asset_id: z.string().uuid().nullable().optional().describe('补充视觉 asset id；null 清除'),
      visual_profile: z.string().optional().describe('视觉档案'),
      image_prompt_notes: z.string().optional().describe('生图补充约束'),
    },
  }, async ({ id, title, content, category, tags, status, entry_type, aliases, machine_keys, primary_asset_id, secondary_asset_id, visual_profile, image_prompt_notes }) => {
    try {
      const supplied = [title, content, category, tags, status, entry_type, aliases, machine_keys, primary_asset_id, secondary_asset_id, visual_profile, image_prompt_notes]
      if (supplied.every((value) => value === undefined)) return textResult('Error: 至少需要提供一项要更新的字段')
      if (title !== undefined && !title.trim()) return textResult('Error: 条目标题不能为空')
      if (primary_asset_id && secondary_asset_id && primary_asset_id === secondary_asset_id) return textResult('Error: 主视觉与补充视觉不能是同一张图')
      let preservedRelationshipTags: string[] = []
      let currentTags: string[] = []
      if (tags !== undefined || entry_type === 'note') {
        const { data: currentTagRow, error: currentTagError } = await supabase.from('wiki_entries')
          .select('tags')
          .eq('user_id', USER_ID)
          .eq('id', id)
          .maybeSingle()
        if (currentTagError) return errorResult(currentTagError)
        if (!currentTagRow) return textResult(`Error: 未找到 Wiki 条目: ${id}`)
        currentTags = ((currentTagRow.tags ?? []) as string[])
        preservedRelationshipTags = currentTags.filter(isWikiRelationshipTag)
      }
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (title !== undefined) updates.title = title.trim()
      if (content !== undefined) updates.content = content
      if (category !== undefined) updates.category = category.trim() || '未分类'
      if (tags !== undefined) updates.tags = [...stripWikiRelationshipTags(tags), ...preservedRelationshipTags]
      if (status !== undefined) updates.status = status
      if (entry_type !== undefined) updates.entry_type = entry_type
      if (aliases !== undefined) updates.aliases = aliases
      if (machine_keys !== undefined) updates.machine_keys = machine_keys
      if (primary_asset_id !== undefined) updates.primary_asset_id = primary_asset_id
      if (secondary_asset_id !== undefined) updates.secondary_asset_id = secondary_asset_id
      if (visual_profile !== undefined) updates.visual_profile = visual_profile
      if (image_prompt_notes !== undefined) updates.image_prompt_notes = image_prompt_notes
      if (entry_type === 'note') {
        updates.tags = stripWikiRelationshipTags(tags !== undefined ? tags : currentTags)
        updates.aliases = []
        updates.machine_keys = []
        updates.primary_asset_id = null
        updates.secondary_asset_id = null
        updates.visual_profile = ''
        updates.image_prompt_notes = ''
      }
      const { data, error } = await supabase.from('wiki_entries').update(updates).eq('user_id', USER_ID).eq('id', id)
        .select('id,title,category,tags,status,entry_type,aliases,machine_keys,primary_asset_id,secondary_asset_id,visual_profile,image_prompt_notes,created_at,updated_at')
      if (error) return errorResult(error)
      if (!data || data.length === 0) return textResult(`Error: 未找到 Wiki 条目: ${id}`)
      return textResult(`Wiki 条目已更新: ${JSON.stringify(data[0])}`)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('list_archive_categories', {
    title: 'List Archive Categories',
    description: '列出记忆档案分类树。',
    annotations: { readOnlyHint: true },
    inputSchema: { scope: z.enum(['chuanchuan', 'syzygy', 'all']).optional().describe('兼容数据分区筛选；读取时通常省略以使用 all') },
  }, async ({ scope }) => {
    try {
      let query = supabase.from('archive_categories').select('id, scope, name, parent_id, sort_order, created_at, updated_at').eq('user_id', USER_ID).order('scope', { ascending: true }).order('sort_order', { ascending: true })
      if (scope && scope !== 'all') query = query.eq('scope', scope)
      const { data, error } = await query
      if (error) return errorResult(error)
      return jsonResult(data)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('read_archives', {
    title: 'Read Archives',
    description: '按分类读取记忆档案条目。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      category_id: z.string().describe('分类 UUID'),
      limit: z.number().optional().describe('返回数量上限，默认20，最大100'),
    },
  }, async ({ category_id, limit }) => {
    try {
      const safeLimit = clampLimit(limit, 20, 100)
      const { data, error } = await supabase.from('archives').select('id, category_id, title, content, keywords, aliases, importance, source, created_at, updated_at').eq('user_id', USER_ID).eq('category_id', category_id).eq('is_deleted', false).order('updated_at', { ascending: false }).limit(safeLimit)
      if (error) return errorResult(error)
      return jsonResult(data)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('search_archives', {
    title: 'Search Archives',
    description: '按关键词搜索记忆档案。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      query: z.string().describe('搜索关键词'),
      scope: z.enum(['chuanchuan', 'syzygy', 'all']).optional().describe('兼容数据分区筛选；读取时通常省略以使用 all'),
      limit: z.number().optional().describe('返回数量上限，默认10，最大50'),
    },
  }, async ({ query, scope, limit }) => {
    try {
      const safeLimit = clampLimit(limit, 10, 50)
      let q = supabase.from('archives').select('id, category_id, title, content, keywords, aliases, importance, source, created_at, updated_at, archive_categories!archives_category_id_fkey!inner(scope, name)').eq('user_id', USER_ID).eq('is_deleted', false).or(`title.ilike.%${query}%,content.ilike.%${query}%,keywords.cs.{${query}}`).order('updated_at', { ascending: false }).limit(safeLimit)
      if (scope && scope !== 'all') q = q.eq('archive_categories.scope', scope)
      const { data, error } = await q
      if (error) return errorResult(error)
      return jsonResult(data)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('add_archive_category', {
    title: 'Add Archive Category',
    description: '新建记忆档案分类。',
    inputSchema: {
      scope: z.enum(['chuanchuan', 'syzygy']).describe('兼容数据分区；写入时沿用目标分类已有分区'),
      name: z.string().describe('分类名称'),
      parent_id: z.string().optional().describe('父分类 UUID，顶层分类不传'),
      sort_order: z.number().optional().describe('排序序号，默认0'),
    },
  }, async ({ scope, name, parent_id, sort_order }) => {
    try {
      const row: Record<string, unknown> = { user_id: USER_ID, scope, name, sort_order: sort_order ?? 0 }
      if (parent_id) row.parent_id = parent_id
      const { data, error } = await supabase.from('archive_categories').insert(row).select()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `分类已创建: ${JSON.stringify(data[0])}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('add_archive', {
    title: 'Add Archive Entry',
    description: '新建一条记忆档案条目。',
    inputSchema: {
      category_id: z.string().describe('所属分类 UUID'),
      title: z.string().describe('档案标题'),
      content: z.string().describe('档案内容'),
      keywords: z.array(z.string()).optional().describe('关键词标签'),
      aliases: z.array(z.string()).optional().describe('别名列表'),
      importance: z.enum(['low', 'normal', 'high', 'critical']).optional().describe('重要程度，默认 normal'),
      source: z.string().optional().describe('写入端，默认 manual'),
    },
  }, async ({ category_id, title, content, keywords, aliases, importance, source }) => {
    try {
      const row: Record<string, unknown> = {
        user_id: USER_ID,
        category_id,
        title,
        content,
        importance: importance ?? 'normal',
        source: source ?? 'manual',
      }
      if (keywords) row.keywords = keywords
      if (aliases) row.aliases = aliases
      const { data, error } = await supabase.from('archives').insert(row).select()
      if (error) return errorResult(error)
      return { content: [{ type: 'text' as const, text: `档案已创建: ${JSON.stringify(data[0])}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('update_archive', {
    title: 'Update Archive Entry',
    description: '更新记忆档案条目，也可软删除。',
    inputSchema: {
      id: z.string().describe('档案 UUID'),
      title: z.string().optional().describe('新标题'),
      content: z.string().optional().describe('新内容'),
      keywords: z.array(z.string()).optional().describe('新关键词'),
      aliases: z.array(z.string()).optional().describe('新别名'),
      importance: z.enum(['low', 'normal', 'high', 'critical']).optional().describe('新重要程度'),
      is_deleted: z.boolean().optional().describe('软删除标记'),
    },
  }, async ({ id, title, content, keywords, aliases, importance, is_deleted }) => {
    try {
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (title !== undefined) updates.title = title
      if (content !== undefined) updates.content = content
      if (keywords !== undefined) updates.keywords = keywords
      if (aliases !== undefined) updates.aliases = aliases
      if (importance !== undefined) updates.importance = importance
      if (is_deleted !== undefined) updates.is_deleted = is_deleted
      const { data, error } = await supabase.from('archives').update(updates).eq('user_id', USER_ID).eq('id', id).select()
      if (error) return errorResult(error)
      if (!data || data.length === 0) return { content: [{ type: 'text' as const, text: `Error: archive not found: ${id}` }] }
      return { content: [{ type: 'text' as const, text: `档案已更新: ${JSON.stringify(data[0])}` }] }
    } catch (err) {
      return errorResult(err)
    }
  })

  // ── 囤粮处 ─────────────────────────────────────────────────────────────────

  server.registerTool('stash_list_folders', {
    title: 'List Stash Folders',
    description: '列出囤粮处格子树及各格条目数量。',
    annotations: { readOnlyHint: true },
    inputSchema: {},
  }, async () => {
    try {
      const [foldersRes, itemsRes] = await Promise.all([
        supabase.from('stash_folders').select(STASH_FOLDER_COLUMNS).eq('user_id', USER_ID).order('sort_order', { ascending: true }).order('created_at', { ascending: true }),
        supabase.from('stash_items').select('folder_id, status').eq('user_id', USER_ID),
      ])
      if (foldersRes.error) return errorResult(foldersRes.error)
      if (itemsRes.error) return errorResult(itemsRes.error)
      const counts = new Map<string | null, { total: number; stashed: number }>()
      for (const row of (itemsRes.data ?? []) as { folder_id: string | null; status: string }[]) {
        const current = counts.get(row.folder_id) ?? { total: 0, stashed: 0 }
        current.total += 1
        if (row.status === 'stashed') current.stashed += 1
        counts.set(row.folder_id, current)
      }
      const folders = ((foldersRes.data ?? []) as { id: string }[]).map((folder) => ({ ...folder, item_count: counts.get(folder.id)?.total ?? 0, stashed_count: counts.get(folder.id)?.stashed ?? 0 }))
      const inbox = counts.get(null) ?? { total: 0, stashed: 0 }
      return jsonResult({ inbox: { item_count: inbox.total, stashed_count: inbox.stashed }, folders })
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('stash_add_folder', {
    title: 'Add Stash Folder',
    description: '新建囤粮处格子，可挂到已有格子下。',
    inputSchema: {
      name: z.string().describe('格子名称'),
      icon: z.string().optional().describe('展示图标（一个 emoji），可空'),
      description: z.string().optional().describe('格子说明，可空'),
      parent_id: z.string().optional().describe('父格子 UUID，一级格子不传'),
      sort_order: z.number().optional().describe('排序序号，默认 0'),
    },
  }, async (input) => {
    try {
      const normalized = normalizeStashFolderInput(input)
      if (!normalized.ok) return textResult(`Error: ${normalized.error}`)
      const { data, error } = await supabase.from('stash_folders').insert({ user_id: USER_ID, ...normalized.row }).select(STASH_FOLDER_COLUMNS).single()
      if (error) return errorResult(error)
      return textResult(`格子已建好: ${JSON.stringify(data)}`)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('stash_read', {
    title: 'Read Stash',
    description: '读取囤粮处内容，可按格子、关键词、状态或写入者筛选。',
    annotations: { readOnlyHint: true },
    inputSchema: {
      folder_id: z.string().optional().describe('格子 UUID（用 stash_list_folders 查询）；传 inbox 只看待归仓；不传则不限格子'),
      query: z.string().optional().describe('关键词，匹配标题 / 正文 / 链接 / 标签'),
      status: STASH_STATUS_SCHEMA.optional().describe('stashed=囤着 / eaten=吃掉了，缺省全部'),
      added_by: STASH_ADDER_SCHEMA.optional().describe('只看某个人 / 端口囤的'),
      limit: z.number().optional().describe('返回数量上限，默认 20，最大 100'),
    },
  }, async ({ folder_id, query, status, added_by, limit }) => {
    try {
      const safeLimit = clampLimit(limit, 20, 100)
      let q = supabase.from('stash_items').select(`${STASH_ITEM_COLUMNS}, stash_folders(name)`).eq('user_id', USER_ID).order('created_at', { ascending: false }).limit(safeLimit)
      if (folder_id === 'inbox') q = q.is('folder_id', null)
      else if (folder_id) q = q.eq('folder_id', folder_id.trim())
      // PostgREST 的 or() 用逗号 / 括号 / 引号做语法，关键词里的这些字符直接剔掉，不做花式转义。
      const keyword = (query ?? '').replace(/[,()"{}]/gu, ' ').replace(/\s+/gu, ' ').trim()
      if (keyword) {
        const escaped = keyword.replace(/[%_\\]/gu, (match) => `\\${match}`)
        q = q.or(`title.ilike.%${escaped}%,content.ilike.%${escaped}%,url.ilike.%${escaped}%,tags.cs.{"${keyword}"}`)
      }
      if (status) q = q.eq('status', status)
      if (added_by) q = q.eq('added_by', added_by)
      const { data, error } = await q
      if (error) return errorResult(error)
      const items = ((data ?? []) as Record<string, unknown>[]).map(({ stash_folders, ...item }) => ({
        ...item,
        folder_name: (stash_folders as { name: string } | null)?.name ?? null,
      })) as Array<Record<string, unknown> & { id: string; folder_name: string | null }>
      const commentsByItem = new Map<string, unknown[]>()
      if (items.length > 0) {
        const { data: commentRows, error: commentError } = await supabase.from('stash_comments').select(STASH_COMMENT_COLUMNS).in('item_id', items.map((item) => item.id as string)).order('created_at', { ascending: true })
        if (commentError) return errorResult(commentError)
        for (const row of (commentRows ?? []) as { item_id: string }[]) {
          const list = commentsByItem.get(row.item_id) ?? []
          list.push(row)
          commentsByItem.set(row.item_id, list)
        }
      }
      return jsonResult(items.map((item) => ({ ...item, comments: commentsByItem.get(item.id as string) ?? [] })))
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('stash_add', {
    title: 'Add Stash Item',
    description: '向囤粮处保存一条链接或文本。',
    inputSchema: {
      title: z.string().optional().describe('标题；有链接时可不传，会从链接凑一个'),
      url: z.string().optional().describe('链接（http / https；裸域名也行）'),
      content: z.string().optional().describe('正文（Markdown），可空；没链接时必填'),
      tags: z.array(z.string()).optional().describe('标签数组，可空'),
      folder_id: z.string().optional().describe('格子 UUID（用 stash_list_folders 查询），不传即待归仓'),
      added_by: STASH_ADDER_SCHEMA.optional().describe('兼容署名字段；通常省略使用默认记录者，端口自行保存时写自己的名字'),
      metadata: STASH_METADATA_SCHEMA.optional().describe('结构化元数据（如 stars / author / cover），可空'),
    },
  }, async (input) => {
    try {
      const normalized = normalizeStashItemInput(input)
      if (!normalized.ok) return textResult(`Error: ${normalized.error}`)
      if (normalized.row.url_key) {
        const { data: existing, error: existingError } = await supabase.from('stash_items').select(STASH_ITEM_COLUMNS).eq('user_id', USER_ID).eq('url_key', normalized.row.url_key).maybeSingle()
        if (existingError) return errorResult(existingError)
        if (existing) return textResult(`这条早囤过了，原样返回（要补话用 stash_comment）: ${JSON.stringify(existing)}`)
      }
      const { data, error } = await supabase.from('stash_items').insert({ user_id: USER_ID, ...normalized.row }).select(STASH_ITEM_COLUMNS).single()
      if (error) return errorResult(error)
      return textResult(`已囤进${normalized.row.folder_id ? '格子' : '待归仓'}: ${JSON.stringify(data)}`)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('stash_update', {
    title: 'Update Stash Item',
    description: '更新囤粮内容的格子、状态、标题、链接、正文、标签或 metadata。',
    inputSchema: {
      id: z.string().describe('粮食 UUID（用 stash_read 查询）'),
      folder_id: z.string().optional().describe('新格子 UUID；传 inbox 挪回待归仓'),
      status: STASH_STATUS_SCHEMA.optional().describe('eaten=吃掉了 / stashed=改回囤着'),
      title: z.string().optional().describe('新标题'),
      url: z.string().optional().describe('新链接（会重新归一化去重）；传空字符串清除链接（此时必须有正文）'),
      content: z.string().optional().describe('新正文（整体替换）；传空字符串清除正文（此时必须有链接）'),
      tags: z.array(z.string()).optional().describe('新标签数组（整体替换）'),
      metadata: STASH_METADATA_SCHEMA.optional().describe('新 metadata（整体替换）'),
    },
  }, async ({ id, folder_id, status, title, url, content, tags, metadata }) => {
    try {
      if ([folder_id, status, title, url, content, tags, metadata].every((value) => value === undefined)) {
        return textResult('Error: folder_id / status / title / url / content / tags / metadata 至少需要提供一项')
      }
      const { data: current, error: readError } = await supabase.from('stash_items').select(STASH_ITEM_COLUMNS).eq('user_id', USER_ID).eq('id', id).maybeSingle()
      if (readError) return errorResult(readError)
      if (!current) return textResult(`Error: 未找到粮食: ${id}`)
      const currentRow = current as typeof current & { url_key?: string | null }
      const merged = normalizeStashItemInput({
        title: title ?? currentRow.title,
        url: url ?? currentRow.url,
        content: content ?? currentRow.content,
        tags: tags ?? currentRow.tags,
        folder_id: folder_id === undefined ? currentRow.folder_id : folder_id === 'inbox' ? null : folder_id,
        added_by: currentRow.added_by,
        status: status ?? currentRow.status,
        metadata: metadata ?? (currentRow.metadata as Record<string, unknown>),
      })
      if (!merged.ok) return textResult(`Error: ${merged.error}`)
      if (merged.row.url_key && merged.row.url_key !== currentRow.url_key) {
        const { data: clash, error: clashError } = await supabase.from('stash_items').select('id, title').eq('user_id', USER_ID).eq('url_key', merged.row.url_key).neq('id', id).maybeSingle()
        if (clashError) return errorResult(clashError)
        if (clash) return textResult(`Error: 这条链接已经囤在另一条里了: ${JSON.stringify(clash)}`)
      }
      // added_by 是谁囤的，改内容不改署名。
      const updates: Record<string, unknown> = { ...merged.row }
      delete updates.added_by
      const { data, error } = await supabase.from('stash_items').update(updates).eq('user_id', USER_ID).eq('id', id).select(STASH_ITEM_COLUMNS).single()
      if (error) return errorResult(error)
      return textResult(`粮食已更新: ${JSON.stringify(data)}`)
    } catch (err) {
      return errorResult(err)
    }
  })

  server.registerTool('stash_comment', {
    title: 'Comment Stash Item',
    description: '在某条囤粮内容下留言或回复。',
    inputSchema: {
      item_id: z.string().describe('粮食 UUID（用 stash_read 查询）'),
      author: STASH_ADDER_SCHEMA.describe('留言者'),
      content: z.string().describe('留言内容'),
    },
  }, async ({ item_id, author, content }) => {
    try {
      const normalized = normalizeStashCommentInput({ author, content })
      if (!normalized.ok) return textResult(`Error: ${normalized.error}`)
      const { data: item, error: itemError } = await supabase.from('stash_items').select('id').eq('user_id', USER_ID).eq('id', item_id).maybeSingle()
      if (itemError) return errorResult(itemError)
      if (!item) return textResult(`Error: 未找到粮食: ${item_id}`)
      const { data, error } = await supabase.from('stash_comments').insert({ user_id: USER_ID, item_id, ...normalized.comment }).select(STASH_COMMENT_COLUMNS).single()
      if (error) return errorResult(error)
      return textResult(`留言已写下: ${JSON.stringify(data)}`)
    } catch (err) {
      return errorResult(err)
    }
  })
}, { instructions: KNOWLEDGE_MCP_INSTRUCTIONS })
