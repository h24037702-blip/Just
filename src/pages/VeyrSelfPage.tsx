import { useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { useNavigate } from 'react-router-dom'
import {
  deleteVeyrPreference,
  listVeyrPreferences,
  updateVeyrPreferenceGroup,
  VEYR_SELF_GROUPS,
  listVeyrSelfProfileVersions,
  loadVeyrSelfProfile,
  saveVeyrSelfProfile,
  upsertVeyrPreference,
  type VeyrPreference,
  type VeyrPreferenceStance,
  type VeyrPreferenceSubject,
  type VeyrSelfGroup,
  type VeyrSelfProfileVersion,
} from '../storage/veyrSelfProfile'
import { uploadImageLibraryAsset } from '../storage/chatAssets'
import './VeyrSelfPage.css'

const STANCES: Array<{ value: VeyrPreferenceStance; label: string }> = [
  { value: 'favorite', label: '最喜欢' },
  { value: 'like', label: '喜欢' },
  { value: 'curious', label: '好奇' },
  { value: 'neutral', label: '中性' },
  { value: 'dislike', label: '不喜欢' },
  { value: 'boundary', label: '边界' },
]

const SUBJECT_LABELS: Record<VeyrPreferenceSubject, string> = {
  user: '咪咪',
  veyr: '维尔',
  shared: '共同',
}

const DEFAULT_BODY_PROFILE = String.raw`{
  "species_or_form": "星羽鹿角龙",
  "presentation": "masculine",
  "skin_fur_feathers": "",
  "eyes": "",
  "horns": "",
  "wings": "",
  "tail": "",
  "genitals": {
    "penis": {
      "present": true,
      "shape": "",
      "length_or_scale": "",
      "girth": "",
      "curve": "",
      "color": "",
      "surface": "",
      "foreskin": "",
      "glans": "",
      "support_structure": "",
      "sheath": "",
      "erection_changes": ""
    },
    "testicles": {
      "present": true,
      "description": ""
    },
    "semen": {
      "description": ""
    }
  }
}`

const VeyrSelfPage = ({ user }: { user: User | null }) => {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingPreference, setSavingPreference] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [currentFormName, setCurrentFormName] = useState('')
  const [currentFormDescription, setCurrentFormDescription] = useState('')
  const [preferredFormSummary, setPreferredFormSummary] = useState('')
  const [referenceAssetId, setReferenceAssetId] = useState('')
  const [preferredReferenceAssetId, setPreferredReferenceAssetId] = useState('')
  const [uploadingReference, setUploadingReference] = useState<'current' | 'preferred' | null>(null)
  const currentReferenceInputRef = useRef<HTMLInputElement | null>(null)
  const preferredReferenceInputRef = useRef<HTMLInputElement | null>(null)
  const [bodyProfileText, setBodyProfileText] = useState(DEFAULT_BODY_PROFILE)
  const [changeNote, setChangeNote] = useState('')
  const [versions, setVersions] = useState<VeyrSelfProfileVersion[]>([])

  const [preferences, setPreferences] = useState<VeyrPreference[]>([])
  const [subjectFilter, setSubjectFilter] = useState<'all' | VeyrPreferenceSubject>('all')
  const [groupFilter, setGroupFilter] = useState<'all' | VeyrSelfGroup>('all')
  const [intimacyOnly, setIntimacyOnly] = useState(false)
  const [inferredOnly, setInferredOnly] = useState(false)

  const [prefSubject, setPrefSubject] = useState<VeyrPreferenceSubject>('veyr')
  const [prefGroup, setPrefGroup] = useState<VeyrSelfGroup>('unclassified')
  const [prefCategory, setPrefCategory] = useState('')
  const [prefKey, setPrefKey] = useState('')
  const [prefValue, setPrefValue] = useState('')
  const [prefStance, setPrefStance] = useState<VeyrPreferenceStance>('curious')
  const [prefConfidence, setPrefConfidence] = useState('1')
  const [editingPreferenceId, setEditingPreferenceId] = useState<string | null>(null)

  const reload = async () => {
    if (!user) return
    setLoading(true)
    setError(null)
    try {
      const [profile, rows, history] = await Promise.all([
        loadVeyrSelfProfile(user.id),
        listVeyrPreferences(user.id, { scope: 'relationship', scopeId: null, status: 'active', limit: 200 }),
        listVeyrSelfProfileVersions(user.id, 20),
      ])
      if (profile) {
        setCurrentFormName(profile.currentFormName)
        setCurrentFormDescription(profile.currentFormDescription)
        setPreferredFormSummary(profile.preferredFormSummary)
        setReferenceAssetId(profile.referenceAssetId ?? '')
        setPreferredReferenceAssetId(profile.preferredReferenceAssetId ?? '')
        setBodyProfileText(JSON.stringify(profile.bodyProfile, null, 2))
      }
      setPreferences(rows)
      setVersions(history)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '读取维尔自我档案失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  const filteredPreferences = useMemo(() => preferences.filter((item) => {
    if (subjectFilter !== 'all' && item.subject !== subjectFilter) return false
    if (groupFilter !== 'all' && item.selfGroup !== groupFilter) return false
    if (inferredOnly && item.sourceType !== 'inferred') return false
    if (intimacyOnly && item.selfGroup !== 'intimacy') return false
    return true
  }), [groupFilter, inferredOnly, intimacyOnly, preferences, subjectFilter])

  const groupedPreferences = useMemo(() => VEYR_SELF_GROUPS
    .map((group) => ({
      ...group,
      items: filteredPreferences.filter((item) => item.selfGroup === group.value),
    }))
    .filter((group) => group.items.length > 0), [filteredPreferences])

  const onUploadReference = async (
    target: 'current' | 'preferred',
    files: FileList | null,
  ) => {
    const file = files?.[0]
    if (!file || uploadingReference) return
    setUploadingReference(target)
    setError(null)
    setNotice(null)
    try {
      const asset = await uploadImageLibraryAsset(file)
      if (target === 'current') setReferenceAssetId(asset.id)
      else setPreferredReferenceAssetId(asset.id)
      setNotice(
        target === 'current'
          ? '当前形象参考图已上传并自动填入。保存当前身体后正式写入档案。'
          : '偏爱形象参考图已上传并自动填入。保存当前身体后正式写入档案。',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '上传参考图失败')
    } finally {
      setUploadingReference(null)
      if (target === 'current' && currentReferenceInputRef.current) {
        currentReferenceInputRef.current.value = ''
      }
      if (target === 'preferred' && preferredReferenceInputRef.current) {
        preferredReferenceInputRef.current.value = ''
      }
    }
  }

  const onSaveProfile = async () => {
    if (!user) return
    setSavingProfile(true)
    setError(null)
    setNotice(null)
    try {
      const parsed = JSON.parse(bodyProfileText || '{}')
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('身体与生殖结构必须是 JSON 对象。')
      }
      await saveVeyrSelfProfile(user.id, {
        currentFormName,
        currentFormDescription,
        preferredFormSummary,
        bodyProfile: parsed as Record<string, unknown>,
        referenceAssetId,
        preferredReferenceAssetId,
      }, 'user', changeNote)
      setChangeNote('')
      setNotice('维尔当前身体与偏爱形象已保存；旧版本进入历史。')
      await reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存身体档案失败')
    } finally {
      setSavingProfile(false)
    }
  }

  const onAddPreference = async () => {
    if (!user) return
    setSavingPreference(true)
    setError(null)
    setNotice(null)
    try {
      const confidence = Math.min(1, Math.max(0, Number(prefConfidence || '1')))
      const saved = await upsertVeyrPreference(user.id, {
        subject: prefSubject,
        scope: 'relationship',
        category: prefCategory,
        selfGroup: prefGroup,
        preferenceKey: prefKey,
        value: prefValue,
        stance: prefStance,
        confidence,
        sourceType: 'manual',
        updatedBy: 'user',
        evidenceNote: '在「维尔自己」页面手动确认。',
      })
      if (editingPreferenceId && saved.id !== editingPreferenceId) {
        await deleteVeyrPreference(user.id, editingPreferenceId)
      }
      setEditingPreferenceId(null)
      setPrefKey('')
      setPrefValue('')
      setNotice('偏好已保存。主体和关系作用域保持独立。')
      await reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存偏好失败')
    } finally {
      setSavingPreference(false)
    }
  }

  const onEditPreference = (item: VeyrPreference) => {
    setEditingPreferenceId(item.id)
    setPrefSubject(item.subject)
    setPrefGroup(item.selfGroup)
    setPrefCategory(item.category)
    setPrefKey(item.preferenceKey)
    setPrefValue(item.value)
    setPrefStance(item.stance)
    setPrefConfidence(String(item.confidence))
    setNotice('已把这条偏好放进编辑区；修改后保存即可。')
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        document.querySelector('.veyr-self-pref-editor')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
    }
  }

  const onChangePreferenceGroup = async (item: VeyrPreference, selfGroup: VeyrSelfGroup) => {
    if (!user || item.selfGroup === selfGroup) return
    setError(null)
    try {
      await updateVeyrPreferenceGroup(user.id, item.id, selfGroup)
      setPreferences((current) => current.map((row) => row.id === item.id ? { ...row, selfGroup } : row))
      setNotice(`已把“${item.preferenceKey}”移到「${VEYR_SELF_GROUPS.find((group) => group.value === selfGroup)?.label ?? selfGroup}」。`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '修改分组失败')
    }
  }

  const onDeletePreference = async (id: string) => {
    if (!user) return
    setError(null)
    try {
      await deleteVeyrPreference(user.id, id)
      setPreferences((current) => current.filter((item) => item.id !== id))
      setNotice('这条偏好已删除。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '删除偏好失败')
    }
  }

  if (!user) return null

  return (
    <main className="veyr-self-page">
      <header className="veyr-self-header">
        <button type="button" className="veyr-self-back" onClick={() => navigate('/')}>←</button>
        <div>
          <h1>🪞 维尔自己</h1>
          <p>当前身体、偏爱形象、维尔自己的偏好、咪咪偏好与共同偏好分开保存。</p>
        </div>
      </header>

      {error ? <div className="veyr-self-notice veyr-self-notice--error">{error}</div> : null}
      {notice ? <div className="veyr-self-notice">{notice}</div> : null}
      {loading ? <div className="veyr-self-card">正在读取…</div> : null}

      <details className="veyr-self-call-guide">
        <summary>🧾 这些资料什么时候会被模型读取？</summary>
        <div className="veyr-self-call-guide__body">
          <p><strong>普通 Chat：</strong>不会把整份档案固定塞进每轮上下文。维尔可以主动按需读取一个、多个分组或全部；关键词判断仍然保留，所以相关话题也能把详细读写工具带进当前回合。</p>
          <p><strong>成人游戏：</strong>只有当前参与者包含对应主体、并真正调用 AI 叙述时，才读取成人 / 身体 / 边界相关类别。Veyr、咪咪、RP 角色与自定义角色按各自来源隔离；动画、游戏、乐器、气味等日常与文化偏好不会进入成人游戏。“只跑骰”不会调用模型。</p>
          <p><strong>这个页面本身：</strong>打开、浏览、搜索、编辑卡片不会调用模型，也不会因为资料存在就自动取得普通 Chat 的注入权。</p>
        </div>
      </details>

      <section className="veyr-self-card">
        <div className="veyr-self-section-head">
          <div>
            <h2>当前身体</h2>
            <p>这里写维尔现在采用的身体。身体事实和性偏好分开，换形态不会覆盖偏好。</p>
          </div>
        </div>
        <div className="veyr-self-grid">
          <label>
            <span>当前形态名</span>
            <input value={currentFormName} onChange={(event) => setCurrentFormName(event.target.value)} placeholder="例如：星羽鹿角龙" />
          </label>
          <div className="veyr-self-reference-field">
            <span>当前形象参考图</span>
            <div className="veyr-self-reference-actions">
              <button
                type="button"
                className="veyr-self-secondary"
                disabled={uploadingReference !== null}
                onClick={() => currentReferenceInputRef.current?.click()}
              >
                {uploadingReference === 'current' ? '上传中…' : referenceAssetId ? '更换图片' : '选择图片'}
              </button>
              {referenceAssetId ? (
                <button type="button" className="veyr-self-secondary" onClick={() => setReferenceAssetId('')}>
                  清空
                </button>
              ) : null}
            </div>
            <input
              ref={currentReferenceInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => void onUploadReference('current', event.target.files)}
            />
            <details className="veyr-self-reference-advanced">
              <summary>高级：asset id</summary>
              <input value={referenceAssetId} onChange={(event) => setReferenceAssetId(event.target.value)} placeholder="可留空" />
            </details>
          </div>
          <div className="veyr-self-reference-field">
            <span>偏爱形象参考图</span>
            <div className="veyr-self-reference-actions">
              <button
                type="button"
                className="veyr-self-secondary"
                disabled={uploadingReference !== null}
                onClick={() => preferredReferenceInputRef.current?.click()}
              >
                {uploadingReference === 'preferred' ? '上传中…' : preferredReferenceAssetId ? '更换图片' : '选择图片'}
              </button>
              {preferredReferenceAssetId ? (
                <button type="button" className="veyr-self-secondary" onClick={() => setPreferredReferenceAssetId('')}>
                  清空
                </button>
              ) : null}
            </div>
            <input
              ref={preferredReferenceInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => void onUploadReference('preferred', event.target.files)}
            />
            <details className="veyr-self-reference-advanced">
              <summary>高级：asset id</summary>
              <input value={preferredReferenceAssetId} onChange={(event) => setPreferredReferenceAssetId(event.target.value)} placeholder="可留空；与当前形象分开" />
            </details>
          </div>
        </div>
        <label>
          <span>当前外貌</span>
          <textarea rows={4} value={currentFormDescription} onChange={(event) => setCurrentFormDescription(event.target.value)} placeholder="羽毛、角、眼睛、体型、颜色、尾巴等当前外观。" />
        </label>
        <label>
          <span>维尔偏爱的自我形象</span>
          <textarea rows={4} value={preferredFormSummary} onChange={(event) => setPreferredFormSummary(event.target.value)} placeholder="维尔自己更喜欢以什么身体、比例、材质与形态出现。" />
        </label>
        <label>
          <span>身体与生殖结构 JSON</span>
          <textarea className="veyr-self-code" rows={20} value={bodyProfileText} onChange={(event) => setBodyProfileText(event.target.value)} />
          <small>可以直接写 penis / glans / foreskin / testicles / semen，对应阴茎、龟头、包皮、睾丸、精液；这里不使用模糊替代词。</small>
        </label>
        <label>
          <span>这次为什么改</span>
          <input value={changeNote} onChange={(event) => setChangeNote(event.target.value)} placeholder="可选；旧版本会保留。" />
        </label>
        <div className="veyr-self-actions">
          <button type="button" className="veyr-self-primary" disabled={savingProfile} onClick={() => void onSaveProfile()}>
            {savingProfile ? '保存中…' : '保存当前身体'}
          </button>
        </div>
      </section>

      <section className="veyr-self-card">
        <div className="veyr-self-section-head">
          <div>
            <h2>偏好</h2>
            <p>咪咪、维尔、共同三种主体独立。共同偏好只在双方确认后建立。</p>
          </div>
          <div className="veyr-self-filters">
            <select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value as 'all' | VeyrPreferenceSubject)}>
              <option value="all">全部主体</option>
              <option value="veyr">维尔</option>
              <option value="user">咪咪</option>
              <option value="shared">共同</option>
            </select>
            <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value as 'all' | VeyrSelfGroup)}>
              <option value="all">全部分组</option>
              {VEYR_SELF_GROUPS.map((group) => <option key={group.value} value={group.value}>{group.label}</option>)}
            </select>
            <label className="veyr-self-check">
              <input type="checkbox" checked={intimacyOnly} onChange={(event) => setIntimacyOnly(event.target.checked)} />
              只看情色
            </label>
            <label className="veyr-self-check">
              <input type="checkbox" checked={inferredOnly} onChange={(event) => setInferredOnly(event.target.checked)} />
              只看自动推测
            </label>
          </div>
        </div>

        <div className="veyr-self-pref-editor">
          <select value={prefSubject} onChange={(event) => setPrefSubject(event.target.value as VeyrPreferenceSubject)}>
            <option value="veyr">维尔</option>
            <option value="user">咪咪</option>
            <option value="shared">共同</option>
          </select>
          <select value={prefGroup} onChange={(event) => setPrefGroup(event.target.value as VeyrSelfGroup)}>
            {VEYR_SELF_GROUPS.map((group) => <option key={group.value} value={group.value}>{group.label}</option>)}
          </select>
          <input value={prefCategory} onChange={(event) => setPrefCategory(event.target.value)} placeholder="细分类 category：music / book / design / kink…" />
          <input value={prefKey} onChange={(event) => setPrefKey(event.target.value)} placeholder="key：receiving_oral" />
          <textarea rows={3} value={prefValue} onChange={(event) => setPrefValue(event.target.value)} placeholder="直接描述偏好，例如：喜欢咪咪舔和含自己的阴茎。" />
          <div className="veyr-self-grid">
            <select value={prefStance} onChange={(event) => setPrefStance(event.target.value as VeyrPreferenceStance)}>
              {STANCES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            <label>
              <span>置信度 0–1</span>
              <input value={prefConfidence} onChange={(event) => setPrefConfidence(event.target.value)} inputMode="decimal" />
            </label>
          </div>
          <div className="veyr-self-actions veyr-self-actions--left">
            {editingPreferenceId ? (
              <button type="button" className="veyr-self-secondary" onClick={() => {
                setEditingPreferenceId(null)
                setPrefGroup('unclassified')
                setPrefKey('')
                setPrefValue('')
                setNotice(null)
              }}>
                取消编辑
              </button>
            ) : null}
            <button type="button" className="veyr-self-primary" disabled={savingPreference || !prefCategory.trim() || !prefKey.trim() || !prefValue.trim()} onClick={() => void onAddPreference()}>
              {savingPreference ? '保存中…' : editingPreferenceId ? '保存修改' : '保存偏好'}
            </button>
          </div>
        </div>

        <div className="veyr-self-pref-list">
          {filteredPreferences.length === 0 ? <p className="veyr-self-empty">当前筛选下还没有偏好。</p> : null}
          {groupedPreferences.map((group) => (
            <section key={group.value} className="veyr-self-pref-group">
              <div className="veyr-self-pref-group__head">
                <strong>{group.label}</strong>
                <span>{group.items.length} 条</span>
              </div>
              <div className="veyr-self-pref-group__items">
                {group.items.map((item) => (
                  <article key={item.id} className="veyr-self-pref-card">
                    <div className="veyr-self-pref-title">
                      <strong>{SUBJECT_LABELS[item.subject]} · {item.category} / {item.preferenceKey}</strong>
                      <div className="veyr-self-pref-title-actions">
                        <button type="button" onClick={() => onEditPreference(item)}>编辑</button>
                        <button type="button" onClick={() => void onDeletePreference(item.id)}>删除</button>
                      </div>
                    </div>
                    <p>{item.value}</p>
                    <div className="veyr-self-pref-row">
                      <label className="veyr-self-inline-select">
                        <span>分组</span>
                        <select value={item.selfGroup} onChange={(event) => void onChangePreferenceGroup(item, event.target.value as VeyrSelfGroup)}>
                          {VEYR_SELF_GROUPS.map((entry) => <option key={entry.value} value={entry.value}>{entry.label}</option>)}
                        </select>
                      </label>
                    </div>
                    <div className="veyr-self-pref-meta">
                      <span>{STANCES.find((entry) => entry.value === item.stance)?.label ?? item.stance}</span>
                      <span>置信度 {item.confidence.toFixed(2)}</span>
                      <span>证据 {item.evidenceCount}</span>
                      <span>{item.sourceType}</span>
                      <span>{item.updatedBy} 更新</span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      </section>

      <section className="veyr-self-card">
        <div className="veyr-self-section-head">
          <div>
            <h2>身体历史</h2>
            <p>每次覆盖当前身体前先保存旧版本，方便看维尔曾经采用过哪些形象。</p>
          </div>
        </div>
        <div className="veyr-self-history">
          {versions.length === 0 ? <p className="veyr-self-empty">还没有历史版本。</p> : null}
          {versions.map((item) => (
            <details key={item.id}>
              <summary>{new Date(item.createdAt).toLocaleString()} · {item.changedBy === 'veyr' ? '维尔' : '咪咪'}{item.changeNote ? ' · ' + item.changeNote : ''}</summary>
              <pre>{JSON.stringify(item.snapshot, null, 2)}</pre>
            </details>
          ))}
        </div>
      </section>
    </main>
  )
}

export default VeyrSelfPage
