import { useCallback, useEffect, useRef, useState } from 'react'
import './pages.css'
import './MemoriesPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'
import { useWorldRealtime } from '../hooks/useWorldRealtime.js'

const CATEGORIES = {
  daily: { label: '日常', tone: 'daily' },
  garden: { label: '花园', tone: 'garden' },
  pet: { label: '宠物', tone: 'pet' },
  letter: { label: '信件', tone: 'letter' },
  gift: { label: '礼物', tone: 'gift' },
}

const CATEGORY_OPTIONS = Object.entries(CATEGORIES).map(([key, value]) => ({
  key,
  label: value.label,
}))

const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

function extensionFor(file) {
  if (file.type === 'image/png') return 'png'
  if (file.type === 'image/webp') return 'webp'
  return 'jpg'
}
const MEMORY_ERROR_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  world_not_found: '找不到这个 World。',
  not_world_member: '你已经不是这个 World 的成员了。',
  world_archived: '这个 World 已经归档，不能再修改回忆。',
  invalid_memory_title: '回忆标题需要是 1–40 个字符。',
  invalid_memory_content: '回忆内容需要是 1–4000 个字符。',
  invalid_memory_date: '请选择有效的回忆日期。',
  invalid_memory_category: '请选择有效的回忆分类。',
  invalid_memory_image: '图片路径无效，请重新选择图片。',
  memory_image_already_used: '这张图片已经被另一条回忆使用，请重新选择图片。',
  memory_not_found: '这段回忆已经不存在了。',
}

function friendlyMemoryError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(MEMORY_ERROR_MESSAGES).find((item) => raw.includes(item))
  if (code) return MEMORY_ERROR_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '操作没有完成，请稍后再试。'
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function todayValue() {
  const date = new Date()
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const INITIAL_DATE = todayValue()

function formatDate(value) {
  // 纯日期字符串按字面解析，避免时区把日期挪一天
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (match) {
    return `${Number(match[1])} 年 ${Number(match[2])} 月 ${Number(match[3])} 日`
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

function nameOf(world, id) {
  return world.members.find((member) => member.id === id)?.name ?? '有人'
}

function sortByDateDesc(list) {
  return [...list].sort((a, b) => new Date(b.date) - new Date(a.date))
}

function excerpt(content, length = 56) {
  const text = content.replace(/\s+/g, ' ').trim()
  return text.length > length ? `${text.slice(0, length)}…` : text
}

function normalizeMemory(row) {
  return {
    id: row.id,
    worldId: row.world_id,
    authorId: row.created_by,
    title: row.title,
    content: row.content,
    date: row.memory_date,
    category: row.category,
    createdAt: row.created_at,
    imagePath: row.image_path ?? null,
    imageUrl: null,
  }
}

function MemoriesHeader({ onCompose }) {
  return (
    <div className="memories-head">
      <div>
        <p className="page__eyebrow">Memories</p>
        <h1 className="page__title">Our Memories</h1>
        <p className="page__text">
          把一起经历的小事贴进相册，慢慢就会变成一本很厚的回忆。
        </p>
      </div>

      {onCompose && (
        <PixelButton onClick={onCompose} aria-label="记录一段新回忆">
          记录一段回忆
        </PixelButton>
      )}
    </div>
  )
}

function MemoriesPage() {
  const { world } = useWorld()

  const [memories, setMemories] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [mode, setMode] = useState('list')
  const [selectedId, setSelectedId] = useState(null)
  const [notice, setNotice] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [imageFile, setImageFile] = useState(null)
  const [imagePreview, setImagePreview] = useState(null)
  const [errors, setErrors] = useState({})
  const [form, setForm] = useState({
    title: '',
    content: '',
    date: INITIAL_DATE,
    category: 'daily',
  })

  const titleRef = useRef(null)

  const selected = memories.find((memory) => memory.id === selectedId) ?? null
  const sorted = sortByDateDesc(memories)

  const loadMemories = useCallback(async () => {
    setLoading(true)
    setError(null)

    const { data, error: loadError } = await supabase
      .from('memories')
      .select('id, world_id, created_by, title, content, memory_date, category, image_path, created_at')
      .eq('world_id', world.id)
      .order('memory_date', { ascending: false })
      .order('created_at', { ascending: false })

    if (loadError) {
      setError('读取回忆失败，请稍后再试。')
      setMemories([])
      setLoading(false)
      return
    }

    const rows = await Promise.all(
      (data ?? []).map(async (row) => {
        const memory = normalizeMemory(row)
        if (!memory.imagePath) return memory

        const { data: signed } = await supabase.storage
          .from('memories')
          .createSignedUrl(memory.imagePath, 3600)

        return { ...memory, imageUrl: signed?.signedUrl ?? null }
      }),
    )

    setMemories(rows)
    setLoading(false)
  }, [world.id])

  useEffect(() => {
    loadMemories()
  }, [loadMemories])

  useWorldRealtime('memories', world.id, loadMemories)

  useEffect(() => {
    if (mode === 'compose') titleRef.current?.focus()
  }, [mode])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(null), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (confirmDelete) document.getElementById('memory-confirm-delete')?.focus()
  }, [confirmDelete])

  function openDetail(id) {
    setSelectedId(id)
    setMode('detail')
    setConfirmDelete(false)
    setNotice(null)
  }

  function backToList() {
    setMode('list')
    setSelectedId(null)
    setConfirmDelete(false)
  }

  function openCompose() {
    setErrors({})
    setNotice(null)
    setImageFile(null)
    setImagePreview(null)
    setForm({
      title: '',
      content: '',
      date: INITIAL_DATE,
      category: 'daily',
    })
    setMode('compose')
  }

  function cancelCompose() {
    if (imagePreview) URL.revokeObjectURL(imagePreview)
    setImageFile(null)
    setImagePreview(null)
    setMode('list')
    setErrors({})
  }

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) {
      setErrors((current) => ({ ...current, [field]: undefined }))
    }
  }

  function handleImageChange(event) {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setErrors((current) => ({ ...current, image: '只支持 JPG、PNG 或 WebP 图片' }))
      event.target.value = ''
      return
    }

    if (file.size > MAX_IMAGE_BYTES) {
      setErrors((current) => ({ ...current, image: '图片不能超过 5MB' }))
      event.target.value = ''
      return
    }

    if (imagePreview) URL.revokeObjectURL(imagePreview)
    setImageFile(file)
    setImagePreview(URL.createObjectURL(file))
    setErrors((current) => ({ ...current, image: undefined }))
  }

  function clearImage() {
    if (imagePreview) URL.revokeObjectURL(imagePreview)
    setImageFile(null)
    setImagePreview(null)
  }
  async function createMemory(event) {
    event.preventDefault()
    if (saving) return

    const nextErrors = {}
    if (!form.title.trim()) nextErrors.title = '给这段回忆起一个名字吧'
    if (!form.content.trim()) nextErrors.content = '回忆的内容不能为空'
    if (!form.date) {
      nextErrors.date = '请选择日期'
    } else if (Number.isNaN(new Date(form.date).getTime())) {
      nextErrors.date = '日期格式不正确'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSaving(true)
    setNotice(null)

    let uploadedPath = null

    try {
      if (imageFile) {
        const id =
          globalThis.crypto?.randomUUID?.() ??
          `${Date.now()}-${Math.random().toString(36).slice(2)}`
        uploadedPath = `${world.id}/${id}.${extensionFor(imageFile)}`

        const { error: uploadError } = await supabase.storage
          .from('memories')
          .upload(uploadedPath, imageFile, {
            contentType: imageFile.type,
            upsert: false,
          })

        if (uploadError) {
          setNotice({ tone: 'error', text: '图片上传失败，请稍后再试。' })
          return
        }
      }

      const { data, error: rpcError } = await supabase.rpc('create_memory', {
        p_world_id: world.id,
        p_title: form.title.trim(),
        p_content: form.content.trim(),
        p_memory_date: form.date,
        p_category: form.category,
        p_image_path: uploadedPath,
      })

      if (rpcError) {
        if (uploadedPath) {
          await supabase.storage.from('memories').remove([uploadedPath])
        }
        setNotice({ tone: 'error', text: friendlyMemoryError(rpcError) })
        return
      }

      if (!data?.memory) {
        if (uploadedPath) {
          await supabase.storage.from('memories').remove([uploadedPath])
        }
        setNotice({ tone: 'error', text: '创建回忆没有返回有效结果，请稍后再试。' })
        return
      }

      let imageUrl = null
      if (uploadedPath) {
        const { data: signed } = await supabase.storage
          .from('memories')
          .createSignedUrl(uploadedPath, 3600)
        imageUrl = signed?.signedUrl ?? null
      }

      if (imagePreview) URL.revokeObjectURL(imagePreview)
      setMemories((list) =>
        sortByDateDesc([
          ...list,
          { ...normalizeMemory(data.memory), imageUrl },
        ]),
      )
      setImageFile(null)
      setImagePreview(null)
      setMode('list')
      setSelectedId(null)
      setNotice({ tone: 'success', text: '这段回忆已经收进相册啦。' })
      setForm({
        title: '',
        content: '',
        date: INITIAL_DATE,
        category: 'daily',
      })    } catch {
      setNotice({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
    } finally {
      setSaving(false)
    }
  }

  function requestDelete() {
    setConfirmDelete(true)
  }

  function cancelDelete() {
    setConfirmDelete(false)
  }

  async function confirmDeleteMemory() {
    if (!selected || deleting) return

    setDeleting(true)

    try {
      const { data, error: rpcError } = await supabase.rpc('delete_memory', {
        p_memory_id: selected.id,
      })

      if (rpcError) {
        setNotice({ tone: 'error', text: friendlyMemoryError(rpcError) })
        return
      }

      let cleanupFailed = false
      if (data?.image_path) {
        const { error: removeError } = await supabase.storage
          .from('memories')
          .remove([data.image_path])
        cleanupFailed = Boolean(removeError)
      }

      setMemories((list) => list.filter((memory) => memory.id !== selected.id))
      setMode('list')
      setSelectedId(null)
      setConfirmDelete(false)
      setNotice({
        tone: cleanupFailed ? 'error' : 'success',
        text: cleanupFailed
          ? '回忆已删除，但图片文件清理失败，请稍后在 Storage 中清理。'
          : '这段回忆已删除。',
      })
    } catch {
      setNotice({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
    } finally {
      setDeleting(false)
    }
  }

  if (loading) {
    return (
      <section className="page">
        <MemoriesHeader />
        <PixelCard tone="cream" className="memories-state">
          <p className="page__text" role="status" aria-live="polite">
            正在翻看回忆相册…
          </p>
        </PixelCard>
      </section>
    )
  }

  if (error) {
    return (
      <section className="page">
        <MemoriesHeader />
        <PixelCard tone="cream" className="memories-state">
          <p className="memories-error" role="alert">
            {error}
          </p>
          <PixelButton onClick={loadMemories}>重新加载</PixelButton>
        </PixelCard>
      </section>
    )
  }

  return (
    <section className="page">
      <MemoriesHeader onCompose={openCompose} />

      {notice && (
        <p
          className={`memories-notice${notice.tone === 'error' ? ' memories-notice--error' : ''}`}
          role="status"
        >
          {notice.text}
        </p>
      )}

      {mode === 'list' && (
        <div className="memories-timeline-wrap">
          <p className="memories-count" aria-live="polite">
            共 {sorted.length} 段回忆
          </p>

          {sorted.length === 0 ? (
            <PixelCard className="memories-empty">
              <p>还没有回忆。记录第一段吧，哪怕只是一件很小的事。</p>
              <PixelButton onClick={openCompose}>记录第一段回忆</PixelButton>
            </PixelCard>
          ) : (
            <ol className="memory-timeline">
              {sorted.map((memory) => {
                const category = CATEGORIES[memory.category] ?? CATEGORIES.daily

                return (
                  <li key={memory.id} className="memory-item">
                    <span className="memory-item__dot" aria-hidden="true" />

                    <button
                      type="button"
                      className="memory-card"
                      onClick={() => openDetail(memory.id)}
                      aria-label={`回忆：${memory.title}，${category.label}，${formatDate(
                        memory.date,
                      )}`}
                    >
                      <span className="memory-card__top">
                        <span className={`memory-tag memory-tag--${category.tone}`}>
                          {category.label}
                        </span>
                        <time className="memory-card__date" dateTime={memory.date}>
                          {formatDate(memory.date)}
                        </time>
                      </span>

                      {memory.imageUrl && (
                        <span className="memory-card__image">
                          <img src={memory.imageUrl} alt={`回忆照片：${memory.title}`} />
                        </span>
                      )}
                      <span className="memory-card__title">{memory.title}</span>
                      <span className="memory-card__excerpt">
                        {excerpt(memory.content)}
                      </span>
                      <span className="memory-card__author">
                        记录者：{nameOf(world, memory.authorId)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </div>
      )}

      {mode === 'detail' && selected && (
        <div className="memory-detail-wrap">
          <PixelButton
            variant="ghost"
            size="sm"
            onClick={backToList}
            aria-label="返回回忆时间线"
          >
            ← 返回时间线
          </PixelButton>

          <PixelCard
            as="article"
            className="memory-detail"
            aria-label={`回忆：${selected.title}`}
          >
            <div className="memory-detail__top">
              <span
                className={`memory-tag memory-tag--${
                  (CATEGORIES[selected.category] ?? CATEGORIES.daily).tone
                }`}
              >
                {(CATEGORIES[selected.category] ?? CATEGORIES.daily).label}
              </span>
              <time className="memory-detail__date" dateTime={selected.date}>
                {formatDate(selected.date)}
              </time>
            </div>

            <h2 className="memory-detail__title">{selected.title}</h2>

            {selected.imageUrl && (
              <div className="memory-detail__image">
                <img src={selected.imageUrl} alt={`回忆照片：${selected.title}`} />
              </div>
            )}

            <div className="memory-detail__content">
              {selected.content.split('\n').map((line, index) =>
                line.trim() ? (
                  <p key={index}>{line}</p>
                ) : (
                  <p key={index} className="memory-detail__gap" />
                ),
              )}
            </div>

            <p className="memory-detail__author">
              记录者：{nameOf(world, selected.authorId)}
            </p>

            {confirmDelete ? (
              <div className="memory-confirm" role="alert">
                <p className="memory-confirm__text">
                  确定删除这段回忆吗？删除后无法恢复。
                </p>
                <div className="memory-confirm__actions">
                  <PixelButton
                    id="memory-confirm-delete"
                    variant="pink"
                    size="sm"
                    onClick={confirmDeleteMemory}
                    disabled={deleting}
                  >
                    {deleting ? '正在删除…' : '确认删除'}
                  </PixelButton>
                  <PixelButton
                    variant="ghost"
                    size="sm"
                    onClick={cancelDelete}
                    disabled={deleting}
                  >
                    取消
                  </PixelButton>
                </div>
              </div>
            ) : (
              <div className="memory-detail__actions">
                <PixelButton
                  variant="ghost"
                  size="sm"
                  className="memory-danger"
                  onClick={requestDelete}
                  aria-label={`删除回忆：${selected.title}`}
                >
                  删除这段回忆
                </PixelButton>
              </div>
            )}
          </PixelCard>
        </div>
      )}

      {mode === 'detail' && !selected && (
        <PixelCard className="memory-missing">
          <p>这段回忆已经不在了。</p>
          <PixelButton onClick={backToList}>返回时间线</PixelButton>
        </PixelCard>
      )}

      {mode === 'compose' && (
        <PixelCard className="memory-compose">
          <h2 className="memory-compose__title">记录一段回忆</h2>

          <form className="memory-form" onSubmit={createMemory} noValidate>
            <div className="memory-form__field">
              <label htmlFor="memory-title">标题</label>
              <input
                id="memory-title"
                ref={titleRef}
                type="text"
                className="memory-form__input"
                value={form.title}
                maxLength={40}
                placeholder="给这段回忆起个名字"
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? 'memory-title-error' : undefined}
                onChange={(event) => updateField('title', event.target.value)}
                disabled={saving}
              />
              {errors.title && (
                <p id="memory-title-error" className="memory-form__error" role="alert">
                  {errors.title}
                </p>
              )}
            </div>

            <div className="memory-form__row">
              <div className="memory-form__field">
                <label htmlFor="memory-date">日期</label>
                <input
                  id="memory-date"
                  type="date"
                  className="memory-form__input"
                  value={form.date}
                  aria-invalid={Boolean(errors.date)}
                  aria-describedby={errors.date ? 'memory-date-error' : undefined}
                  onChange={(event) => updateField('date', event.target.value)}
                  disabled={saving}
                />
                {errors.date && (
                  <p id="memory-date-error" className="memory-form__error" role="alert">
                    {errors.date}
                  </p>
                )}
              </div>

              <div className="memory-form__field">
                <label htmlFor="memory-category">分类</label>
                <select
                  id="memory-category"
                  className="memory-form__select"
                  value={form.category}
                  onChange={(event) => updateField('category', event.target.value)}
                  disabled={saving}
                >
                  {CATEGORY_OPTIONS.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="memory-form__field">
              <label htmlFor="memory-content">内容</label>
              <textarea
                id="memory-content"
                rows={6}
                className="memory-form__textarea"
                value={form.content}
                maxLength={4000}
                placeholder="那天发生了什么？"
                aria-invalid={Boolean(errors.content)}
                aria-describedby={
                  errors.content ? 'memory-content-error' : undefined
                }
                onChange={(event) => updateField('content', event.target.value)}
                disabled={saving}
              />
              {errors.content && (
                <p id="memory-content-error" className="memory-form__error" role="alert">
                  {errors.content}
                </p>
              )}
            </div>

            <div className="memory-form__field">
              <label htmlFor="memory-image">照片（可选）</label>
              <input
                id="memory-image"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="memory-form__file"
                onChange={handleImageChange}
                disabled={saving}
              />
              <p className="memory-form__hint">
                支持 JPG、PNG、WebP，单张不超过 5MB。
              </p>
              {imagePreview && (
                <div className="memory-image-preview">
                  <img src={imagePreview} alt="待上传的回忆照片预览" />
                  <PixelButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={clearImage}
                    disabled={saving}
                  >
                    移除图片
                  </PixelButton>
                </div>
              )}
              {errors.image && (
                <p className="memory-form__error" role="alert">
                  {errors.image}
                </p>
              )}
            </div>
            <div className="memory-form__actions">
              <PixelButton type="submit" disabled={saving}>
                {saving ? '正在收进相册…' : '收进相册'}
              </PixelButton>
              <PixelButton
                type="button"
                variant="ghost"
                onClick={cancelCompose}
                disabled={saving}
              >
                取消
              </PixelButton>
            </div>
          </form>
        </PixelCard>
      )}
    </section>
  )
}

export default MemoriesPage
