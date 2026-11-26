import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { readSkillImportFile } from '../lib/skillImport'
import { supabase } from '../supabase/client'
import './PromptLibraryPage.css'

type PromptCategory = 'base' | 'style' | 'scenario'
type PromptRow = { id:string; name:string; category:PromptCategory; content:string; version:number }

const labelFor = (category: PromptCategory) => category === 'base' ? '基础' : category === 'style' ? '文风' : '任务 / 场景'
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
  const importRef=useRef<HTMLInputElement|null>(null)

  const load=async()=>{
    if(!supabase){setStatus('idle');return}
    setStatus('loading');setMessage(null)
    const {data,error}=await supabase.from('prompt_templates').select('id,name,category,content,version').eq('active',true).order('name')
    if(error){setStatus('error');setMessage(error.message);return}
    const next=(data??[]).filter((row)=>['base','style','scenario'].includes(row.category) && !String(row.name).startsWith('machine_')).map((row)=>({id:row.id,name:row.name,category:row.category as PromptCategory,content:row.content,version:row.version}))
    setRows(next);setStatus('idle')
  }
  useEffect(()=>{void load()},[])

  const visible=useMemo(()=>filter==='all'?rows:rows.filter((row)=>row.category===filter),[filter,rows])
  const edit=(row:PromptRow)=>{setSelected(row);setName(row.name);setCategory(row.category);setContent(row.content);setMessage(null)}
  const reset=()=>{setSelected(null);setName('');setCategory('style');setContent('');setMessage(null)}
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

  return <main className="prompt-library-page">
    <header className="prompt-library-header"><button className="ghost" onClick={()=>navigate('/')}>← 首页</button><div><p className="prompt-kicker">PROMPT LIBRARY</p><h1>提示词库</h1><p>把常用文风、任务规则和基础指令分开保存、版本化复用，不再挤在一个大框里。</p></div><button className="primary" onClick={reset}>新建</button></header>
    <div className="prompt-library-layout">
      <section className="prompt-list-panel">
        <div className="prompt-filters">{(['all','base','style','scenario'] as const).map((item)=><button key={item} className={filter===item?'active':''} onClick={()=>setFilter(item)}>{item==='all'?'全部':labelFor(item)}</button>)}</div>
        {status==='loading'?<p className="tips">读取中…</p>:null}
        {visible.map((row)=><button key={row.id} className={`prompt-list-item${selected?.id===row.id?' is-active':''}`} onClick={()=>edit(row)}><span><strong>{row.name}</strong><small>{labelFor(row.category)}</small></span><small>v{row.version}</small></button>)}
        {!visible.length&&status!=='loading'?<p className="tips">这一类还没有提示词。</p>:null}
      </section>
      <section className="prompt-editor-panel">
        <div className="prompt-editor-heading"><div><h2>{selected?'编辑并发布新版本':'新建提示词'}</h2><p>{selected?`${selected.name} · v${selected.version}`:'名称会转换成稳定内部标识。'}</p></div><input ref={importRef} type="file" className="rp-hidden-input" accept=".txt,.md,.json,text/plain,text/markdown,application/json" onChange={(event)=>void importFile(event.target.files?.[0]??null)}/><button className="ghost" onClick={()=>importRef.current?.click()}>从文件导入</button></div>
        {!selected?<input value={name} onChange={(event)=>setName(event.target.value)} placeholder="名称，例如 前小说文风 / 逐句围读"/>:null}
        <label>类型<select value={category} onChange={(event)=>setCategory(event.target.value as PromptCategory)}><option value="base">基础</option><option value="style">文风</option><option value="scenario">任务 / 场景</option></select></label>
        <textarea rows={18} value={content} onChange={(event)=>setContent(event.target.value)} placeholder="写入完整提示词正文……"/>
        {message?<p className={status==='error'?'field-error':'tips'}>{message}</p>:null}
        <div className="prompt-editor-actions"><button className="ghost" onClick={reset}>清空编辑器</button><button className="primary" disabled={!content.trim()||status==='saving'} onClick={()=>void save()}>{status==='saving'?'保存中…':selected?'发布新版本':'保存提示词'}</button></div>
      </section>
    </div>
  </main>
}
export default PromptLibraryPage
