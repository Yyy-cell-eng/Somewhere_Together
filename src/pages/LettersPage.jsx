import { useCallback, useEffect, useRef, useState } from 'react'
import './pages.css'
import './LettersPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import {
  HeartSprite,
  PlantSprite,
  StarSprite,
} from '../components/sprites/SceneSprites.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'
import { useWorldRealtime } from '../hooks/useWorldRealtime.js'

const STATIONERY = [
  { key: 'cream', label: '奶油纸' },
  { key: 'pink', label: '粉格纸' },
  { key: 'sky', label: '天空信纸' },
]

const STICKERS = [
  { key: 'none', label: '不贴' },
  { key: 'heart', label: '爱心' },
  { key: 'flower', label: '小花' },
  { key: 'star', label: '星星' },
]

const STICKER_LABEL = {
  heart: '爱心贴纸',
  flower: '小花贴纸',
  star: '星星贴纸',
}

const LETTER_ERROR_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  world_not_found: '找不到这个 World。',
  not_world_member: '你已经不是这个 World 的成员了。',
  world_archived: '这个 World 已经归档，不能再写信。',
  invalid_recipient: '收件人必须是同一 World 的另一名 active 成员。',
  invalid_letter_title: '信件标题需要是 1–40 个字符。',
  invalid_letter_content: '信件正文需要是 1–4000 个字符。',
  invalid_letter_stationery: '请选择有效的信纸样式。',
  invalid_letter_sticker: '请选择有效的贴纸。',
  letter_not_found: '这封信已经不存在了。',
  letter_not_ready: '还没有到送达时间，暂时不能打开这封信。',
  letter_read_forbidden: '只有收件人可以标记这封信为已读。',
}

function friendlyLetterError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(LETTER_ERROR_MESSAGES).find((item) => raw.includes(item))
  if (code) return LETTER_ERROR_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '操作没有完成，请稍后再试。'
}

function formatDate(iso) {
  const date = new Date(iso)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

function formatDateTime(iso) {
  const date = new Date(iso)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${String(
    date.getHours(),
  ).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function nameOf(world, id) {
  return world.members.find((member) => member.id === id)?.name ?? '有人'
}

function normalizeLetter(row) {
  return {
    id: row.id,
    worldId: row.world_id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    title: row.title,
    content: row.content,
    stationery: row.stationery,
    sticker: row.sticker,
    createdAt: row.created_at,
    deliverAt: row.deliver_at ?? row.created_at,
    readAt: row.read_at,
  }
}

function previewOf(content) {
  return content.replace(/\s+/g, ' ').trim().slice(0, 44)
}

function emptyForm(other) {
  return {
    toId: other?.id ?? '',
    title: '',
    body: '',
    stationery: 'cream',
    sticker: 'none',
    deliverAt: '',
  }
}

function StickerSprite({ name, width = 18 }) {
  if (name === 'heart') return <HeartSprite width={width} />
  if (name === 'flower') return <PlantSprite stage="bloom" width={width} />
  if (name === 'star') return <StarSprite width={width} />
  return null
}

function LettersHeader({ canCompose, onCompose }) {
  return (
    <div className="letters-head">
      <div>
        <p className="page__eyebrow">Letters</p>
        <h1 className="page__title">Our Mailbox</h1>
        <p className="page__text">
          慢慢写一封信，把想说的话留在这里。信箱会替你们保管每一封。
        </p>
      </div>

      {onCompose && (
        <PixelButton
          onClick={onCompose}
          disabled={!canCompose}
          title={canCompose ? undefined : '等待伙伴加入后就可以写信了'}
          aria-label="写一封新信"
        >
          写一封信
        </PixelButton>
      )}
    </div>
  )
}

function LettersPage() {
  const { world } = useWorld()
  const { user } = useAuth()
  const me = world.members.find((member) => member.id === user?.id) ?? world.members[0]
  const other = world.members.find((member) => member.id !== me?.id && !member.pending)
  const canCompose = Boolean(me && other)

  const [letters, setLetters] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [mode, setMode] = useState('list')
  const [selectedId, setSelectedId] = useState(null)
  const [notice, setNotice] = useState(null)
  const [sending, setSending] = useState(false)
  const [errors, setErrors] = useState({})
  const [form, setForm] = useState(() => emptyForm(other))

  const titleRef = useRef(null)

  const unreadCount = letters.filter(
    (letter) => letter.recipientId === me?.id && !letter.readAt,
  ).length
  const selected = letters.find((letter) => letter.id === selectedId) ?? null

  const loadLetters = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true)
    setError(null)

    const { data, error: loadError } = await supabase
      .from('letters')
      .select(
        'id, world_id, sender_id, recipient_id, title, content, stationery, sticker, created_at, deliver_at, read_at',
      )
      .eq('world_id', world.id)
      .order('created_at', { ascending: false })

    if (loadError) {
      setError('读取信箱失败，请稍后再试。')
      setLetters([])
      setLoading(false)
      return
    }

    setLetters((data ?? []).map(normalizeLetter))
    setLoading(false)
  }, [world.id])

  useEffect(() => {
    loadLetters()
  }, [loadLetters])

  useWorldRealtime('letters', world.id, loadLetters)

  useEffect(() => {
    const timer = setInterval(() => loadLetters(false), 60000)
    return () => clearInterval(timer)
  }, [loadLetters])

  useEffect(() => {
    if (mode === 'compose') titleRef.current?.focus()
  }, [mode])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(null), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  async function markRead(letter) {
    if (!letter || letter.recipientId !== me?.id || letter.readAt) return

    const { data, error: rpcError } = await supabase.rpc('mark_letter_read', {
      p_letter_id: letter.id,
    })

    if (rpcError) {
      setNotice({ tone: 'error', text: friendlyLetterError(rpcError) })
      return
    }

    if (data?.read_at) {
      setLetters((list) =>
        list.map((item) =>
          item.id === letter.id ? { ...item, readAt: data.read_at } : item,
        ),
      )
    }
  }

  function openLetter(id) {
    const letter = letters.find((item) => item.id === id)
    setSelectedId(id)
    setMode('detail')
    if (letter) markRead(letter)
  }

  function backToList() {
    setMode('list')
    setSelectedId(null)
  }

  function openCompose() {
    if (!canCompose) {
      setNotice({ tone: 'error', text: '等待伙伴加入后就可以写信了。' })
      return
    }

    setErrors({})
    setNotice(null)
    setForm(emptyForm(other))
    setMode('compose')
  }

  function cancelCompose() {
    setMode('list')
    setErrors({})
  }

  function updateField(field, value) {
    setForm((current) => ({ ...current, [field]: value }))
    if (errors[field]) {
      setErrors((current) => ({ ...current, [field]: undefined }))
    }
  }

  async function sendLetter(event) {
    event.preventDefault()
    if (sending) return

    const nextErrors = {}
    if (!form.title.trim()) nextErrors.title = '请填写信件标题'
    if (!form.body.trim()) nextErrors.body = '正文还不能为空，写一点什么吧'
    if (form.deliverAt) {
      const deliverTime = new Date(form.deliverAt).getTime()
      if (Number.isNaN(deliverTime)) {
        nextErrors.deliverAt = '送达时间格式不正确'
      } else if (deliverTime <= Date.now()) {
        nextErrors.deliverAt = '送达时间需要晚于现在'
      }
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    if (!other || !canCompose) {
      setNotice({ tone: 'error', text: '等待伙伴加入后就可以写信了。' })
      return
    }

    setSending(true)
    setNotice(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('send_letter', {
        p_world_id: world.id,
        p_recipient_id: other.id,
        p_title: form.title.trim(),
        p_content: form.body.trim(),
        p_stationery: form.stationery,
        p_sticker: form.sticker,
        p_deliver_at: form.deliverAt
          ? new Date(form.deliverAt).toISOString()
          : new Date().toISOString(),
      })

      if (rpcError) {
        setNotice({ tone: 'error', text: friendlyLetterError(rpcError) })
        return
      }

      if (!data?.letter) {
        setNotice({ tone: 'error', text: '寄信没有返回有效结果，请稍后再试。' })
        return
      }

      setLetters((list) => [normalizeLetter(data.letter), ...list])
      setMode('list')
      setSelectedId(null)
      setNotice({ tone: 'success', text: '信件已经寄出，等对方打开吧。' })
      setForm(emptyForm(other))
    } catch {
      setNotice({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
    } finally {
      setSending(false)
    }
  }

  if (loading) {
    return (
      <section className="page">
        <LettersHeader canCompose={false} />
        <PixelCard tone="cream" className="letters-state">
          <p className="page__text" role="status" aria-live="polite">
            正在打开信箱…
          </p>
        </PixelCard>
      </section>
    )
  }

  if (error) {
    return (
      <section className="page">
        <LettersHeader canCompose={false} />
        <PixelCard tone="cream" className="letters-state">
          <p className="letters-error" role="alert">
            {error}
          </p>
          <PixelButton onClick={loadLetters}>重新加载</PixelButton>
        </PixelCard>
      </section>
    )
  }

  return (
    <section className="page">
      <LettersHeader canCompose={canCompose} onCompose={openCompose} />

      {notice && (
        <p
          className={`letters-notice${notice.tone === 'error' ? ' letters-notice--error' : ''}`}
          role="status"
        >
          {notice.text}
        </p>
      )}

      {mode === 'list' && (
        <div className="letters-list-wrap">
          <p className="letters-count" aria-live="polite">
            共 {letters.length} 封 · 未读 {unreadCount} 封
          </p>

          {letters.length === 0 ? (
            <p className="letters-empty">
              还没有信。{canCompose ? '写下第一封吧。' : '等待伙伴加入后，就可以互相写信了。'}
            </p>
          ) : (
            <ul className="letter-list">
              {letters.map((letter) => {
                const incoming = letter.recipientId === me?.id
                const unread = incoming && !letter.readAt
                const scheduled = new Date(letter.deliverAt).getTime() > Date.now()

                return (
                  <li key={letter.id}>
                    <button
                      type="button"
                      className={`letter-card${unread ? ' letter-card--unread' : ''}`}
                      onClick={() => openLetter(letter.id)}
                      aria-label={`${unread ? '未读' : '已读'}信件：${letter.title}，${
                        incoming ? '来自' : '寄给'
                      }${incoming ? nameOf(world, letter.senderId) : nameOf(world, letter.recipientId)}`}
                    >
                      <span className="letter-card__top">
                        <span
                          className={`letter-card__badge${
                            incoming
                              ? ' letter-card__badge--in'
                              : ' letter-card__badge--out'
                          }`}
                        >
                          {incoming ? '收到' : '寄出'}
                        </span>
                        <span className="letter-card__date">
                          {scheduled
                            ? `定时 ${formatDateTime(letter.deliverAt)}`
                            : formatDate(letter.createdAt)}
                        </span>
                      </span>

                      <span className="letter-card__title">{letter.title}</span>

                      <span className="letter-card__meta">
                        {nameOf(world, letter.senderId)} → {nameOf(world, letter.recipientId)}
                      </span>

                      <span className="letter-card__preview">{previewOf(letter.content)}</span>

                      <span className="letter-card__foot">
                        {unread && <span className="letter-card__dot" />}
                        <span className="letter-card__sticker">
                          <StickerSprite name={letter.sticker} />
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {mode === 'detail' && selected && (
        <div className="letter-detail-wrap">
          <PixelButton
            variant="ghost"
            size="sm"
            onClick={backToList}
            aria-label="返回信箱列表"
          >
            ← 返回信箱
          </PixelButton>

          <PixelCard
            as="article"
            className={`letter-detail letter-paper--${selected.stationery}`}
            aria-label={`信件：${selected.title}`}
          >
            <p className="letter-detail__meta">
              {nameOf(world, selected.senderId)} → {nameOf(world, selected.recipientId)} ·{' '}
              {formatDate(selected.createdAt)}
            </p>
            <p className="letter-detail__meta">
              {new Date(selected.deliverAt).getTime() > Date.now()
                ? `定时送达：${formatDateTime(selected.deliverAt)}`
                : `送达：${formatDateTime(selected.deliverAt)}`}
            </p>
            <h2 className="letter-detail__title">{selected.title}</h2>

            <div className="letter-detail__body">
              {selected.content.split('\n').map((line, index) =>
                line.trim() ? (
                  <p key={index}>{line}</p>
                ) : (
                  <p key={index} className="letter-detail__gap" />
                ),
              )}
            </div>

            <p className="letter-detail__sign">— {nameOf(world, selected.senderId)}</p>

            {selected.sticker && selected.sticker !== 'none' && (
              <p className="letter-detail__sticker">
                <StickerSprite name={selected.sticker} width={24} />
                <span>{STICKER_LABEL[selected.sticker] ?? '贴纸'}</span>
              </p>
            )}
          </PixelCard>
        </div>
      )}

      {mode === 'compose' && (
        <PixelCard className="letter-compose">
          <h2 className="letter-compose__title">写一封信</h2>

          <form className="letter-form" onSubmit={sendLetter} noValidate>
            <div className="letter-form__field">
              <label htmlFor="letter-to">收件人</label>
              <select
                id="letter-to"
                className="letter-form__select"
                value={form.toId}
                onChange={(event) => updateField('toId', event.target.value)}
                disabled={sending}
              >
                <option value={other?.id}>{other?.name}</option>
              </select>
            </div>

            <div className="letter-form__field">
              <label htmlFor="letter-title">标题</label>
              <input
                id="letter-title"
                ref={titleRef}
                type="text"
                className="letter-form__input"
                value={form.title}
                maxLength={40}
                placeholder="给这封信起一个名字"
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? 'letter-title-error' : undefined}
                onChange={(event) => updateField('title', event.target.value)}
                disabled={sending}
              />
              {errors.title && (
                <p id="letter-title-error" className="letter-form__error" role="alert">
                  {errors.title}
                </p>
              )}
            </div>

            <div className="letter-form__field">
              <label htmlFor="letter-body">正文</label>
              <textarea
                id="letter-body"
                rows={7}
                className="letter-form__textarea"
                value={form.body}
                maxLength={4000}
                placeholder="想对 TA 说些什么？"
                aria-invalid={Boolean(errors.body)}
                aria-describedby={errors.body ? 'letter-body-error' : undefined}
                onChange={(event) => updateField('body', event.target.value)}
                disabled={sending}
              />
              {errors.body && (
                <p id="letter-body-error" className="letter-form__error" role="alert">
                  {errors.body}
                </p>
              )}
            </div>

            <fieldset className="letter-form__group" disabled={sending}>
              <legend>信纸样式</legend>
              <div className="stationery-options">
                {STATIONERY.map((option) => (
                  <label
                    key={option.key}
                    className={`stationery-option stationery-option--${option.key}${
                      form.stationery === option.key ? ' is-active' : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="stationery"
                      value={option.key}
                      checked={form.stationery === option.key}
                      onChange={() => updateField('stationery', option.key)}
                      className="letter-form__sr"
                    />
                    <span className="stationery-option__paper" aria-hidden="true" />
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="letter-form__group" disabled={sending}>
              <legend>贴纸</legend>
              <div className="sticker-options">
                {STICKERS.map((option) => (
                  <label
                    key={option.key}
                    className={`sticker-option${
                      form.sticker === option.key ? ' is-active' : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="sticker"
                      value={option.key}
                      checked={form.sticker === option.key}
                      onChange={() => updateField('sticker', option.key)}
                      className="letter-form__sr"
                    />
                    <span className="sticker-option__icon" aria-hidden="true">
                      {option.key === 'none' ? (
                        <span className="sticker-option__none">×</span>
                      ) : (
                        <StickerSprite name={option.key} width={18} />
                      )}
                    </span>
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="letter-form__field">
              <label htmlFor="letter-deliver-at">定时送达（可选）</label>
              <input
                id="letter-deliver-at"
                type="datetime-local"
                className="letter-form__input"
                value={form.deliverAt}
                aria-invalid={Boolean(errors.deliverAt)}
                aria-describedby={
                  errors.deliverAt ? 'letter-deliver-error' : 'letter-deliver-hint'
                }
                onChange={(event) => updateField('deliverAt', event.target.value)}
                disabled={sending}
              />
              <p id="letter-deliver-hint" className="letter-form__hint">
                留空会立即送达；选择未来时间后，收件人在送达前无法读取正文。
              </p>
              {errors.deliverAt && (
                <p id="letter-deliver-error" className="letter-form__error" role="alert">
                  {errors.deliverAt}
                </p>
              )}
            </div>

            <div className="letter-form__actions">
              <PixelButton type="submit" disabled={sending}>
                {sending ? '正在寄出…' : '寄出这封信'}
              </PixelButton>
              <PixelButton
                type="button"
                variant="ghost"
                onClick={cancelCompose}
                disabled={sending}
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

export default LettersPage
