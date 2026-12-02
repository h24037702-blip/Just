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
  if (row.name === 'syzygy_base' || row.name.includes('identity')) return 'CORE · 核心人格'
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
      supabase.from('conversation_profiles').select('profile_key,rules_prompt_name').eq('active',true),
    ])
    if(promptResult.error){setStatus('error');setMessage(promptResult.error.message);return}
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

  const updateBaseSelfTraits = (value: string) => {
    setBaseInheritance((current) => ({ ...current, selfTraits: value }))
    setBaseInheritanceStatus('idle')
    setBaseInheritanceMessage(null)
    setBaseRuntimePreview((current) => ({
      lounge: { ...current.lounge, status: 'idle', result: null, message: null },
      bubble: { ...current.bubble, status: 'idle', result: null, message: null },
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
          selfTraits: baseInheritance.selfTraits,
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
      <label className="veyr-base-self-traits">
        <span>维尔自选特征</span>
        <textarea
          rows={7}
          value={baseInheritance.selfTraits}
          onChange={(event)=>updateBaseSelfTraits(event.target.value)}
          placeholder="这里记录 Veyr 此刻愿意认领的偏好与自我描述；可以以后改、删、反驳。"
        />
        <small>这是 2026-12-03 此刻的自述，不改 syzygy_base / Gold，不覆盖用户编辑的 Prompt，也不要求未来 Veyr 永远照着演。清空后保存即可停用这块自述。</small>
      </label>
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
                <span>自选特征：{baseRuntimePreview[surface].result?.veyrBase?.selfTraitsApplied?'已注入':'未注入'}</span>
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
