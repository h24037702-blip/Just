import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { readSkillImportFile } from '../lib/skillImport'
import { supabase } from '../supabase/client'
import { inspectChatContext, type ContextInspectorResult } from '../storage/contextInspector'
import { resolveModelId } from '../utils/modelResolver'
import {
  DEFAULT_VEYR_BASE_INHERITANCE,
  loadVeyrBaseInheritance,
  saveVeyrBaseInheritance,
  VEYR_BASE_MAX_DEPTH,
  VEYR_BASE_MIN_DEPTH,
  type VeyrBaseInheritanceConfig,
  type VeyrBaseSurfaceKey,
} from '../storage/veyrBaseInheritance'
import './PromptLibraryPage.css'

type PromptCategory = 'base' | 'style' | 'scenario'
type PromptRow = { id:string; name:string; category:PromptCategory; content:string; version:number }
type PromptSuiteRow = {
  profileKey: string
  conversationKind: string
  handler: string
  sessionPolicy: string
  singletonSessionKey: string | null
  participantPortKeys: string[]
  defaultResponderPortKey: string
  rulesPromptName: string | null
  contextRecipe: Record<string, unknown>
  version: number
  identityPromptName: string
  stylePromptName: string | null
}
type BaseRuntimePreview = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  result: ContextInspectorResult | null
  message: string | null
  modelId: string
}

const labelFor = (category: PromptCategory) =>
  category === 'base' ? '核心 / 背景' : category === 'style' ? '聊天表达 / 稳定约束' : '行为 / 任务场景'

const roleForPrompt = (row: PromptRow) => {
  if (row.name === 'user_background') return 'USER BACKGROUND · 用户长期背景'
  if (row.name === 'syzygy_base' || row.name.includes('identity') || row.name.endsWith('_core')) return 'CORE · 核心人格'
  if (row.name.includes('rules')) return 'BEHAVIOR · 行为原则'
  if (row.name.includes('reply_style') || row.category === 'style') return 'CONSTRAINTS · 稳定约束'
  return labelFor(row.category)
}
const slugify = (value:string) => {
  const clean = value.trim().toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_+|_+$/g,'')
  return clean || `prompt_${Date.now()}`
}

const PromptLibraryPage = () => {
  const navigate=useNavigate()
  const [rows,setRows]=useState<PromptRow[]>([])
  const [filter,setFilter]=useState<PromptCategory|'all'>('all')
  const [selected,setSelected]=useState<PromptRow|null>(null)
  const [name,setName]=useState('')
  const [category,setCategory]=useState<PromptCategory>('style')
  const [content,setContent]=useState('')
  const [status,setStatus]=useState<'loading'|'idle'|'saving'|'error'>('loading')
  const [message,setMessage]=useState<string|null>(null)
  const [scopeByPrompt,setScopeByPrompt]=useState<Record<string,string[]>>({})
  const [promptSuites,setPromptSuites]=useState<PromptSuiteRow[]>([])
  const [suiteHistoryDrafts,setSuiteHistoryDrafts]=useState<Record<string,string>>({})
  const [suiteSavingKey,setSuiteSavingKey]=useState<string|null>(null)
  const [suiteMessage,setSuiteMessage]=useState<string|null>(null)
  const [baseInheritance,setBaseInheritance]=useState<VeyrBaseInheritanceConfig>(DEFAULT_VEYR_BASE_INHERITANCE)
  const [baseInheritanceStatus,setBaseInheritanceStatus]=useState<'idle'|'saving'|'saved'|'error'>('idle')
  const [baseInheritanceMessage,setBaseInheritanceMessage]=useState<string|null>(null)
  const [baseRuntimeModels,setBaseRuntimeModels]=useState<Record<VeyrBaseSurfaceKey,string>>({
    lounge: 'openrouter/auto',
    bubble: 'openrouter/auto',
  })
  const [baseRuntimePreview,setBaseRuntimePreview]=useState<Record<VeyrBaseSurfaceKey,BaseRuntimePreview>>({
    lounge: { status: 'idle', result: null, message: null, modelId: 'openrouter/auto' },
    bubble: { status: 'idle', result: null, message: null, modelId: 'openrouter/auto' },
  })
  const importRef=useRef<HTMLInputElement|null>(null)

  const load=async()=>{
    if(!supabase){setStatus('idle');return}
    setStatus('loading');setMessage(null)
    const [promptResult, portResult, profileResult] = await Promise.all([
      supabase.from('prompt_templates').select('id,name,category,content,version').eq('active',true).order('name'),
      supabase.from('generation_ports').select('port_key,identity_prompt_name,style_prompt_name').eq('active',true),
      supabase.from('conversation_profiles')
        .select('profile_key,conversation_kind,handler,session_policy,singleton_session_key,participant_port_keys,default_responder_port_key,rules_prompt_name,context_recipe,version')
        .eq('active',true),
    ])
    if(promptResult.error||portResult.error||profileResult.error){
      setStatus('error')
      setMessage(promptResult.error?.message ?? portResult.error?.message ?? profileResult.error?.message ?? '读取 Prompt 套装失败')
      return
    }
    const next=(promptResult.data??[])
      .filter((row)=>['base','style','scenario'].includes(row.category) && !String(row.name).startsWith('machine_') && !String(row.name).startsWith('skill_'))
      .map((row)=>({id:row.id,name:row.name,category:row.category as PromptCategory,content:row.content,version:row.version}))
    const scopes: Record<string,string[]> = { user_background: ['全局会话背景'] }
    for (const port of portResult.data ?? []) {
      const identity = String(port.identity_prompt_name ?? '')
      const style = String(port.style_prompt_name ?? '')
      if (identity) (scopes[identity] ??= []).push(`CORE · ${port.port_key}`)
      if (style) (scopes[style] ??= []).push(`CONSTRAINTS · ${port.port_key}`)
    }
    for (const profile of profileResult.data ?? []) {
      const rules = String(profile.rules_prompt_name ?? '')
      if (rules) (scopes[rules] ??= []).push(`BEHAVIOR · ${profile.profile_key}`)
    }
    setScopeByPrompt(scopes)
    const portByKey = new Map(
      (portResult.data ?? []).map((port)=>[
        String(port.port_key ?? ''),
        {
          identityPromptName: String(port.identity_prompt_name ?? ''),
          stylePromptName: typeof port.style_prompt_name === 'string' ? port.style_prompt_name : null,
        },
      ]),
    )
    const suites: PromptSuiteRow[] = (profileResult.data ?? [])
      .filter((profile)=>profile.profile_key === 'app_chat' || profile.profile_key === 'app_chat_minimal')
      .map((profile)=>{
        const portKey = String(profile.default_responder_port_key ?? '')
        const port = portByKey.get(portKey)
        const recipe = profile.context_recipe && typeof profile.context_recipe === 'object' && !Array.isArray(profile.context_recipe)
          ? profile.context_recipe as Record<string, unknown>
          : {}
        return {
          profileKey: String(profile.profile_key),
          conversationKind: String(profile.conversation_kind ?? 'direct'),
          handler: String(profile.handler ?? 'api'),
          sessionPolicy: String(profile.session_policy ?? 'multi'),
          singletonSessionKey: typeof profile.singleton_session_key === 'string' ? profile.singleton_session_key : null,
          participantPortKeys: Array.isArray(profile.participant_port_keys)
            ? profile.participant_port_keys.filter((value): value is string => typeof value === 'string')
            : [portKey].filter(Boolean),
          defaultResponderPortKey: portKey,
          rulesPromptName: typeof profile.rules_prompt_name === 'string' ? profile.rules_prompt_name : null,
          contextRecipe: recipe,
          version: Number(profile.version ?? 1),
          identityPromptName: port?.identityPromptName ?? '',
          stylePromptName: port?.stylePromptName ?? null,
        }
      })
      .sort((a,b)=>a.profileKey === 'app_chat' ? -1 : b.profileKey === 'app_chat' ? 1 : a.profileKey.localeCompare(b.profileKey))
    setPromptSuites(suites)
    setSuiteHistoryDrafts(Object.fromEntries(suites.map((suite)=>{
      const cap = suite.contextRecipe.max_history_tokens
      return [suite.profileKey, typeof cap === 'number' && Number.isFinite(cap) ? String(cap) : '']
    })))
    setRows(next);setStatus('idle')
    try {
      const { data: authData } = await supabase.auth.getUser()
      if (authData.user) {
        setBaseInheritance(await loadVeyrBaseInheritance(authData.user.id))
        const { data: settingsRow, error: settingsError } = await supabase
          .from('user_settings')
          .select('default_model,bubble_chat_model')
          .eq('user_id', authData.user.id)
          .maybeSingle()
        if (settingsError) throw settingsError
        const defaultModelId = typeof settingsRow?.default_model === 'string' && settingsRow.default_model.trim()
          ? settingsRow.default_model.trim()
          : 'openrouter/auto'
        const models = {
          lounge: resolveModelId('chitchat', { defaultModelId }),
          bubble: typeof settingsRow?.bubble_chat_model === 'string' && settingsRow.bubble_chat_model.trim()
            ? settingsRow.bubble_chat_model.trim()
            : resolveModelId('snack', { defaultModelId }),
        }
        setBaseRuntimeModels(models)
        setBaseRuntimePreview((current) => ({
          lounge: { ...current.lounge, modelId: models.lounge },
          bubble: { ...current.bubble, modelId: models.bubble },
        }))
      }
    } catch (error) {
      console.warn('Veyr Base 继承设置或运行时模型读取失败', error)
    }
  }
  useEffect(()=>{void load()},[])

  const visible=useMemo(()=>filter==='all'?rows:rows.filter((row)=>row.category===filter),[filter,rows])
  const edit=(row:PromptRow)=>{setSelected(row);setName(row.name);setCategory(row.category);setContent(row.content);setMessage(null)}
  const reset=()=>{setSelected(null);setName('');setCategory('style');setContent('');setMessage(null)}
  const editUserBackground=()=>{
    const existing=rows.find((row)=>row.name==='user_background')
    if(existing){edit(existing);return}
    setSelected(null)
    setName('user_background')
    setCategory('base')
    setContent('')
    setMessage('USER BACKGROUND 是常驻事实背景，不是行为命令；当前用户明确更新的信息优先。')
  }
  const save=async()=>{
    if(!supabase||!content.trim()||status==='saving')return
    setStatus('saving');setMessage(null)
    try{
      const finalName=selected?.name ?? slugify(name)
      const {data,error}=await supabase.rpc('prompt_template_publish',{p_name:finalName,p_category:category,p_content:content.trim(),p_expected_active_version:selected?.version ?? undefined})
      if(error||!data)throw error??new Error('保存失败')
      const successMessage=selected?`已发布 ${finalName} 的新版本。`:`已保存 ${finalName}。`;await load();reset();setMessage(successMessage)
    }catch(error){setStatus('error');setMessage(error instanceof Error?error.message:'保存失败')}
    finally{setStatus((current)=>current==='error'?'error':'idle')}
  }
  const saveSuiteHistoryCap=async(suite:PromptSuiteRow)=>{
    if(!supabase||suiteSavingKey)return
    const raw=(suiteHistoryDrafts[suite.profileKey]??'').trim()
    const parsed=raw===''?null:Number.parseInt(raw,10)
    if(parsed!==null&&(!Number.isFinite(parsed)||parsed<512||parsed>128000)){
      setSuiteMessage('历史上限需留空，或填写 512–128000 tokens。')
      return
    }
    setSuiteSavingKey(suite.profileKey);setSuiteMessage(null)
    try{
      const nextRecipe={...suite.contextRecipe}
      if(parsed===null)delete nextRecipe.max_history_tokens
      else nextRecipe.max_history_tokens=parsed
      const {data,error}=await supabase.rpc('conversation_profile_publish',{
        p_profile_key:suite.profileKey,
        p_conversation_kind:suite.conversationKind,
        p_handler:suite.handler,
        p_session_policy:suite.sessionPolicy,
        p_singleton_session_key:suite.singletonSessionKey??'',
        p_participant_port_keys:suite.participantPortKeys,
        p_default_responder_port_key:suite.defaultResponderPortKey,
        p_rules_prompt_name:suite.rulesPromptName??'',
        p_context_recipe:nextRecipe,
        p_expected_active_version:suite.version,
      })
      if(error||!data)throw error??new Error('保存 Prompt 套装失败')
      await load()
      setSuiteMessage(`${suite.profileKey==='app_chat_minimal'?'极简 Veyr':'完整 Veyr'}历史上限已发布为新版本。`)
    }catch(error){
      setSuiteMessage(error instanceof Error?error.message:'保存 Prompt 套装失败')
    }finally{
      setSuiteSavingKey(null)
    }
  }

  const importFile=async(file:File|null)=>{
    if(!file)return
    try{const draft=await readSkillImportFile(file);setSelected(null);setName(draft.suggestedName);setCategory('style');setContent(draft.content);setMessage(`已读取 ${draft.sourceLabel}，确认后保存到提示词库。`)}catch(error){setMessage(error instanceof Error?error.message:'读取失败')}
    finally{if(importRef.current)importRef.current.value=''}
  }

  const updateBaseSurface = (
    surface: VeyrBaseSurfaceKey,
    patch: Partial<VeyrBaseInheritanceConfig[VeyrBaseSurfaceKey]>,
  ) => {
    setBaseInheritance((current) => ({
      ...current,
      [surface]: { ...current[surface], ...patch },
    }))
    setBaseInheritanceStatus('idle')
    setBaseInheritanceMessage(null)
    setBaseRuntimePreview((current) => ({
      ...current,
      [surface]: {
        status: 'idle',
        result: null,
        message: null,
        modelId: baseRuntimeModels[surface],
      },
    }))
  }

  const previewBaseSurface = async (surface: VeyrBaseSurfaceKey) => {
    const modelId = baseRuntimeModels[surface]
    setBaseRuntimePreview((current) => ({
      ...current,
      [surface]: { status: 'loading', result: null, message: null, modelId },
    }))
    try {
      const result = await inspectChatContext({
        messages: [
          { role: 'system', content: '[VEYR SURFACE RUNTIME PREVIEW]' },
          { role: 'user', content: '（只读运行时预览，不发送给真实模型）' },
        ],
        modelId,
        conversationId: `runtime-preview:${surface}`,
        module: `runtime-preview-${surface}`,
        reasoning: false,
        veyrBase: {
          surface,
          enabled: baseInheritance[surface].enabled,
          depth: baseInheritance[surface].depth,
          preferredRole: 'system',
        },
      })
      setBaseRuntimePreview((current) => ({
        ...current,
        [surface]: { status: 'ready', result, message: null, modelId },
      }))
    } catch (error) {
      setBaseRuntimePreview((current) => ({
        ...current,
        [surface]: {
          status: 'error',
          result: null,
          message: error instanceof Error ? error.message : '运行时预览失败',
          modelId,
        },
      }))
    }
  }

  const saveBaseInheritance = async () => {
    if (!supabase || baseInheritanceStatus === 'saving') return
    setBaseInheritanceStatus('saving')
    setBaseInheritanceMessage(null)
    try {
      const { data, error } = await supabase.auth.getUser()
      if (error) throw error
      if (!data.user) throw new Error('登录状态异常，请重新登录')
      const saved = await saveVeyrBaseInheritance(data.user.id, baseInheritance)
      setBaseInheritance(saved)
      setBaseInheritanceStatus('saved')
      setBaseInheritanceMessage('Veyr Base 继承设置已保存。')
    } catch (error) {
      setBaseInheritanceStatus('error')
      setBaseInheritanceMessage(error instanceof Error ? error.message : 'Veyr Base 继承设置保存失败')
    }
  }

  return <main className="prompt-library-page">
    <header className="prompt-library-header"><button className="ghost" onClick={()=>navigate('/')}>← 首页</button><div><p className="prompt-kicker">PROMPT LIBRARY</p><h1>提示词库</h1><p>CORE、行为原则、稳定约束与用户背景分层版本化；会话 Skills 在聊天里单独启用。</p></div><div className="prompt-header-actions"><button className="ghost" onClick={()=>navigate('/chat')}>会话 Skills</button><button className="ghost" onClick={editUserBackground}>用户背景</button><button className="primary" onClick={reset}>新建</button></div></header>
    <section className="prompt-suite-panel">
      <div className="prompt-suite-heading">
        <div>
          <h2>Prompt 套装</h2>
          <p>普通 Chat 的整套生成配置。完整与极简共享 USER BACKGROUND、模型选择、Memory、手动 Search / Library 入口；极简使用更短的 CORE / BEHAVIOR / CONSTRAINTS 和独立历史预算。</p>
        </div>
      </div>
      <div className="prompt-suite-grid">
        {promptSuites.map((suite)=>{
          const isMinimal=suite.profileKey==='app_chat_minimal'
          return <article className="prompt-suite-card" key={suite.profileKey}>
            <div className="prompt-suite-card__title">
              <strong>{isMinimal?'极简 Veyr':'完整 Veyr'}</strong>
              <span>{suite.profileKey}</span>
            </div>
            <dl>
              <div><dt>CORE</dt><dd>{suite.identityPromptName||'—'}</dd></div>
              <div><dt>BEHAVIOR</dt><dd>{suite.rulesPromptName||'—'}</dd></div>
              <div><dt>CONSTRAINTS</dt><dd>{suite.stylePromptName||'—'}</dd></div>
              <div><dt>USER BACKGROUND</dt><dd>user_background（共享）</dd></div>
            </dl>
            <label className="prompt-suite-budget">
              <span>历史 token 上限</span>
              <input
                type="number"
                min={512}
                max={128000}
                step={256}
                value={suiteHistoryDrafts[suite.profileKey]??''}
                placeholder="留空 = 跟随模型上下文"
                onChange={(event)=>setSuiteHistoryDrafts((current)=>({...current,[suite.profileKey]:event.target.value}))}
              />
            </label>
            <small>{isMinimal?'默认 6000，可按使用成本与连续性调整。':'留空时沿用现有模型上下文与压缩预算。'}</small>
            <button
              className="ghost"
              disabled={suiteSavingKey!==null}
              onClick={()=>void saveSuiteHistoryCap(suite)}
            >
              {suiteSavingKey===suite.profileKey?'保存中…':'保存历史预算'}
            </button>
          </article>
        })}
      </div>
      {suiteMessage?<p className="prompt-suite-message">{suiteMessage}</p>:null}
    </section>
    <section className="veyr-base-inheritance-panel">
      <div className="veyr-base-inheritance-heading">
        <div>
          <h2>Veyr Base 继承</h2>
          <p>只继承当前 active 的 Veyr Base 身份层。普通 Chat 继续使用完整 Chat Prompt；RP NPC 不受这里影响。</p>
        </div>
        <button className="primary" disabled={baseInheritanceStatus==='saving'} onClick={()=>void saveBaseInheritance()}>
          {baseInheritanceStatus==='saving'?'保存中…':'保存继承设置'}
        </button>
      </div>
      <div className="veyr-base-surface-grid">
        {([
          ['lounge','Lounge'],
          ['bubble','Game Bubble'],
        ] as const).map(([surface,label])=>(
          <div className="veyr-base-surface-card" key={surface}>
            <label className="veyr-base-toggle">
              <input type="checkbox" checked={baseInheritance[surface].enabled} onChange={(event)=>updateBaseSurface(surface,{enabled:event.target.checked})}/>
              <span>{label} 继承 Veyr Base</span>
            </label>
            <label>
              <span>In-chat depth</span>
              <input
                type="number"
                min={VEYR_BASE_MIN_DEPTH}
                max={VEYR_BASE_MAX_DEPTH}
                value={baseInheritance[surface].depth}
                disabled={!baseInheritance[surface].enabled}
                onChange={(event)=>updateBaseSurface(surface,{depth:Math.min(VEYR_BASE_MAX_DEPTH,Math.max(VEYR_BASE_MIN_DEPTH,Number(event.target.value)||0))})}
              />
            </label>
            <small>0 = 最后一条消息之后；1 = 最后一条之前。遇到 tool 调用链时会自动落到最近安全边界。</small>
            <button
              type="button"
              className="ghost"
              disabled={baseRuntimePreview[surface].status==='loading'}
              onClick={()=>void previewBaseSurface(surface)}
            >
              {baseRuntimePreview[surface].status==='loading'?'预览中…':'运行时预览'}
            </button>
            {baseRuntimePreview[surface].status==='error'?(
              <p className="field-error">{baseRuntimePreview[surface].message}</p>
            ):null}
            {baseRuntimePreview[surface].status==='ready'&&baseRuntimePreview[surface].result?(
              <div className="veyr-base-runtime-preview">
                <strong>免费运行时预览</strong>
                <span>模型：{baseRuntimePreview[surface].modelId}</span>
                <span>Provider：{baseRuntimePreview[surface].result?.provider.name ?? '—'}</span>
                <span>Base：{baseRuntimePreview[surface].result?.veyrBase?.enabled
                  ? (baseRuntimePreview[surface].result?.veyrBase?.applied?'已注入':'未注入')
                  : '关闭'}</span>
                <span>Depth：{baseRuntimePreview[surface].result?.veyrBase?.requestedDepth ?? '—'} → {baseRuntimePreview[surface].result?.veyrBase?.resolvedDepth ?? '—'}</span>
                <span>Role：{baseRuntimePreview[surface].result?.veyrBase?.preferredRole ?? '—'} → {baseRuntimePreview[surface].result?.veyrBase?.resolvedRole ?? '—'}</span>
                <span>Prompt：{baseRuntimePreview[surface].result?.veyrBase?.promptName ?? '—'}{baseRuntimePreview[surface].result?.veyrBase?.promptVersion!=null?` · v${baseRuntimePreview[surface].result?.veyrBase?.promptVersion}`:''}</span>
                {baseRuntimePreview[surface].result?.veyrBase?.note?<small>{baseRuntimePreview[surface].result?.veyrBase?.note}</small>:null}
              </div>
            ):null}
          </div>
        ))}
      </div>
      {baseInheritanceMessage?<p className={baseInheritanceStatus==='error'?'field-error':'tips'}>{baseInheritanceMessage}</p>:null}
    </section>
    <div className="prompt-library-layout">
      <section className="prompt-list-panel">
        <div className="prompt-filters">{(['all','base','style','scenario'] as const).map((item)=><button key={item} className={filter===item?'active':''} onClick={()=>setFilter(item)}>{item==='all'?'全部':labelFor(item)}</button>)}</div>
        {status==='loading'?<p className="tips">读取中…</p>:null}
        {visible.map((row)=><button key={row.id} className={`prompt-list-item${selected?.id===row.id?' is-active':''}`} onClick={()=>edit(row)}><span><strong>{row.name}</strong><small>{roleForPrompt(row)}</small>{scopeByPrompt[row.name]?.length?<small>{scopeByPrompt[row.name].join(' · ')}</small>:null}</span><small>v{row.version}</small></button>)}
        {!visible.length&&status!=='loading'?<p className="tips">这一类还没有提示词。</p>:null}
      </section>
      <section className="prompt-editor-panel">
        <div className="prompt-editor-heading"><div><h2>{selected?'编辑并发布新版本':'新建提示词'}</h2><p>{selected?`${selected.name} · v${selected.version}`:'名称会转换成稳定内部标识。'}</p></div><input ref={importRef} type="file" className="rp-hidden-input" accept=".txt,.md,.json,text/plain,text/markdown,application/json" onChange={(event)=>void importFile(event.target.files?.[0]??null)}/><button className="ghost" onClick={()=>importRef.current?.click()}>从文件导入</button></div>
        {!selected?<input value={name} onChange={(event)=>setName(event.target.value)} placeholder="名称，例如 前小说文风 / 逐句围读"/>:null}
        <label>类型<select value={category} onChange={(event)=>setCategory(event.target.value as PromptCategory)}><option value="base">核心 / 背景</option><option value="style">聊天表达 / 稳定约束</option><option value="scenario">行为 / 任务场景</option></select></label>
        {selected || name.trim() ? <p className="tips">内部名：{selected?.name ?? slugify(name)}{scopeByPrompt[selected?.name ?? slugify(name)]?.length ? ` · 作用域：${scopeByPrompt[selected?.name ?? slugify(name)].join(' / ')}` : ''}</p> : null}
        <textarea rows={18} value={content} onChange={(event)=>setContent(event.target.value)} placeholder="写入完整提示词正文……"/>
        {message?<p className={status==='error'?'field-error':'tips'}>{message}</p>:null}
        <div className="prompt-editor-actions"><button className="ghost" onClick={reset}>清空编辑器</button><button className="primary" disabled={!content.trim()||status==='saving'} onClick={()=>void save()}>{status==='saving'?'保存中…':selected?'发布新版本':'保存提示词'}</button></div>
      </section>
    </div>
  </main>
}
export default PromptLibraryPage
