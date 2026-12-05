import { useCallback, useEffect, useRef, useState } from 'react'
import './pages.css'
import './GiftsPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import {
  GiftBoxSprite,
  PlantSprite,
  StarSprite,
  HeartSprite,
} from '../components/sprites/SceneSprites.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'
import { useWorldRealtime } from '../hooks/useWorldRealtime.js'

const BOXES = [
  { key: 'butter', label: '奶油黄' },
  { key: 'pink', label: '淡粉色' },
  { key: 'sky', label: '天空蓝' },
]

const ITEMS = [
  { key: 'flower', label: '一朵小花' },
  { key: 'star', label: '一颗星星' },
  { key: 'heart', label: '一颗爱心' },
]

const ITEM_LABEL = {
  flower: '一朵小花',
  star: '一颗星星',
  heart: '一颗爱心',
}

const GIFT_ERROR_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  world_not_found: '找不到这个 World。',
  not_world_member: '你已经不是这个 World 的成员了。',
  world_archived: '这个 World 已经归档，不能再送礼物。',
  invalid_recipient: '收件人必须是同一 World 的另一名 active 成员。',
  invalid_gift_title: '礼物名称需要是 1–40 个字符。',
  invalid_gift_message: '礼物留言需要是 1–1000 个字符。',
  invalid_gift_item: '请选择有效的礼物内容。',
  invalid_gift_box: '请选择有效的礼盒外观。',
  invalid_gift_open_time: '开启时间必须晚于现在。',
  gift_not_found: '这份礼物已经不存在了。',
  gift_open_forbidden: '只有收件人可以打开这份礼物。',
  gift_not_ready: '还没有到开启时间，再等一等吧。',
}

function friendlyGiftError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(GIFT_ERROR_MESSAGES).find((item) => raw.includes(item))
  if (code) return GIFT_ERROR_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '操作没有完成，请稍后再试。'
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function formatDateTime(iso) {
  const date = new Date(iso)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`
}

function formatDate(iso) {
  const date = new Date(iso)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

function toLocalInput(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`
}

function defaultOpenTime() {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(20, 0, 0, 0)
  return toLocalInput(date)
}

const MIN_OPEN_TIME = toLocalInput(new Date())

function isOpenableNow(gift, memberId) {
  return (
    Boolean(gift) &&
    gift.toId === memberId &&
    !gift.openedAt &&
    Date.now() >= new Date(gift.opensAt).getTime()
  )
}

function nameOf(world, id) {
  return world.members.find((member) => member.id === id)?.name ?? '有人'
}

function remainingLabel(opensAt) {
  const diff = new Date(opensAt).getTime() - Date.now()
  if (diff <= 0) return '可以开启啦'
  const hours = Math.ceil(diff / 3600000)
  if (hours < 24) return `还有 ${hours} 小时`
  return `还有 ${Math.ceil(hours / 24)} 天`
}

function GiftItemSprite({ item, width = 64 }) {
  if (item === 'flower') return <PlantSprite stage="bloom" width={width} />
  if (item === 'heart') return <HeartSprite width={width} />
  return <StarSprite width={width} />
}

function normalizeGift(row) {
  return {
    id: row.id,
    worldId: row.world_id,
    fromId: row.sender_id,
    toId: row.recipient_id,
    title: row.title,
    message: row.message,
    item: row.item_key,
    box: row.box_key,
    opensAt: row.opens_at,
    openedAt: row.opened_at,
    createdAt: row.created_at,
  }
}

function emptyForm(other) {
  return {
    toId: other?.id ?? '',
    item: 'flower',
    box: 'pink',
    message: '',
    opensAt: defaultOpenTime(),
  }
}

function GiftsHeader({ canCompose, onCompose }) {
  return (
    <div className="gifts-head">
      <div>
        <p className="page__eyebrow">Gifts</p>
        <h1 className="page__title">Surprise Gifts</h1>
        <p className="page__text">
          准备一份小心意，选一个日子，让期待慢慢长大。
        </p>
      </div>

      {onCompose && (
        <PixelButton
          onClick={onCompose}
          disabled={!canCompose}
          title={canCompose ? undefined : '等待伙伴加入后就可以送礼物了'}
          aria-label="送出一份新礼物"
        >
          送出礼物
        </PixelButton>
      )}
    </div>
  )
}

function GiftsPage() {
  const { world } = useWorld()
  const { user } = useAuth()
  const me = world.members.find((member) => member.id === user?.id) ?? world.members[0]
  const other = world.members.find((member) => member.id !== me?.id && !member.pending)
  const canCompose = Boolean(me && other)

  const [gifts, setGifts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [mode, setMode] = useState('list')
  const [selectedId, setSelectedId] = useState(null)
  const [notice, setNotice] = useState(null)
  const [celebrating, setCelebrating] = useState(false)
  const [sending, setSending] = useState(false)
  const [opening, setOpening] = useState(false)
  const [errors, setErrors] = useState({})
  const [form, setForm] = useState(() => emptyForm(other))

  const messageRef = useRef(null)

  const selected = gifts.find((gift) => gift.id === selectedId) ?? null
  const unopenedCount = gifts.filter(
    (gift) => gift.toId === me?.id && !gift.openedAt,
  ).length

  const loadGifts = useCallback(async () => {
    setLoading(true)
    setError(null)

    const { data, error: loadError } = await supabase
      .from('gifts')
      .select(
        'id, world_id, sender_id, recipient_id, title, message, item_key, box_key, opens_at, opened_at, created_at',
      )
      .eq('world_id', world.id)
      .order('created_at', { ascending: false })

    if (loadError) {
      setError('读取礼物失败，请稍后再试。')
      setGifts([])
      setLoading(false)
      return
    }

    setGifts((data ?? []).map(normalizeGift))
    setLoading(false)
  }, [world.id])

  useEffect(() => {
    loadGifts()
  }, [loadGifts])

  useWorldRealtime('gifts', world.id, loadGifts)

  useEffect(() => {
    if (mode === 'compose') messageRef.current?.focus()
  }, [mode])

  useEffect(() => {
    if (!notice) return undefined
    const timer = setTimeout(() => setNotice(null), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!celebrating) return undefined
    const timer = setTimeout(() => setCelebrating(false), 2400)
    return () => clearTimeout(timer)
  }, [celebrating])

  // 每分钟刷新一次，让倒计时文案保持更新
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000)
    return () => clearInterval(id)
  }, [])

  function canOpenGift(gift) {
    return (
      Boolean(gift) &&
      gift.toId === me?.id &&
      !gift.openedAt &&
      now >= new Date(gift.opensAt).getTime()
    )
  }

  function openDetail(id) {
    setSelectedId(id)
    setMode('detail')
    setNotice(null)
  }

  function backToList() {
    setMode('list')
    setSelectedId(null)
    setCelebrating(false)
  }

  function openCompose() {
    if (!canCompose) {
      setNotice({ tone: 'error', text: '等待伙伴加入后就可以送礼物了。' })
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

  async function sendGift(event) {
    event.preventDefault()
    if (sending) return

    const nextErrors = {}
    if (!form.message.trim()) nextErrors.message = '写一句想对 TA 说的话吧'
    if (!form.opensAt) {
      nextErrors.opensAt = '请选择开启日期'
    } else if (Number.isNaN(new Date(form.opensAt).getTime())) {
      nextErrors.opensAt = '开启日期格式不正确'
    } else if (new Date(form.opensAt).getTime() <= Date.now()) {
      nextErrors.opensAt = '开启日期需要晚于现在'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    if (!other || !canCompose) {
      setNotice({ tone: 'error', text: '等待伙伴加入后就可以送礼物了。' })
      return
    }

    setSending(true)
    setNotice(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('send_gift', {
        p_world_id: world.id,
        p_recipient_id: other.id,
        p_title: ITEM_LABEL[form.item] ?? '一份小礼物',
        p_message: form.message.trim(),
        p_item_key: form.item,
        p_box_key: form.box,
        p_opens_at: new Date(form.opensAt).toISOString(),
      })

      if (rpcError) {
        setNotice({ tone: 'error', text: friendlyGiftError(rpcError) })
        return
      }

      if (!data?.gift) {
        setNotice({ tone: 'error', text: '送出礼物没有返回有效结果，请稍后再试。' })
        return
      }

      setGifts((list) => [normalizeGift(data.gift), ...list])
      setMode('list')
      setSelectedId(null)
      setNotice({ tone: 'success', text: '礼物已经送出，等一个特别的日子打开吧。' })
      setForm(emptyForm(other))
    } catch {
      setNotice({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
    } finally {
      setSending(false)
    }
  }

  async function openGift(gift) {
    if (!gift || !isOpenableNow(gift, me?.id) || opening) return

    setOpening(true)
    setNotice(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('open_gift', {
        p_gift_id: gift.id,
      })

      if (rpcError) {
        setNotice({ tone: 'error', text: friendlyGiftError(rpcError) })
        return
      }

      if (!data?.opened_at) {
        setNotice({ tone: 'error', text: '打开礼物没有返回有效结果，请稍后再试。' })
        return
      }

      setGifts((list) =>
        list.map((item) =>
          item.id === gift.id ? { ...item, openedAt: data.opened_at } : item,
        ),
      )
      setCelebrating(true)
      setNotice({ tone: 'success', text: '礼物打开啦，希望你喜欢这份心意。' })
    } catch {
      setNotice({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
    } finally {
      setOpening(false)
    }
  }

  if (loading) {
    return (
      <section className="page">
        <GiftsHeader canCompose={false} />
        <PixelCard tone="cream" className="gifts-state">
          <p className="page__text" role="status" aria-live="polite">
            正在打开礼物盒…
          </p>
        </PixelCard>
      </section>
    )
  }

  if (error) {
    return (
      <section className="page">
        <GiftsHeader canCompose={false} />
        <PixelCard tone="cream" className="gifts-state">
          <p className="gifts-error" role="alert">
            {error}
          </p>
          <PixelButton onClick={loadGifts}>重新加载</PixelButton>
        </PixelCard>
      </section>
    )
  }

  return (
    <section className="page">
      <GiftsHeader canCompose={canCompose} onCompose={openCompose} />

      {notice && (
        <p
          className={`gifts-notice${notice.tone === 'error' ? ' gifts-notice--error' : ''}`}
          role="status"
        >
          {notice.text}
        </p>
      )}

      {mode === 'list' && (
        <div className="gifts-list-wrap">
          <p className="gifts-count" aria-live="polite">
            共 {gifts.length} 份 · 待开启 {unopenedCount} 份
          </p>

          {gifts.length === 0 ? (
            <p className="gifts-empty">
              还没有礼物。{canCompose ? '准备第一份惊喜吧。' : '等待伙伴加入后，就可以互送礼物了。'}
            </p>
          ) : (
            <ul className="gift-list">
              {gifts.map((gift) => {
                const incoming = gift.toId === me?.id
                const opened = Boolean(gift.openedAt)
                const ready = canOpenGift(gift)

                return (
                  <li key={gift.id}>
                    <button
                      type="button"
                      className={`gift-card${opened ? ' gift-card--opened' : ''}`}
                      onClick={() => openDetail(gift.id)}
                      aria-label={`${incoming ? '收到' : '送出'}的礼物：${gift.title}，${
                        opened ? '已开启' : ready ? '可以开启' : remainingLabel(gift.opensAt)
                      }`}
                    >
                      <span className="gift-card__top">
                        <span
                          className={`gift-card__badge${
                            incoming
                              ? ' gift-card__badge--in'
                              : ' gift-card__badge--out'
                          }`}
                        >
                          {incoming ? '收到' : '送出'}
                        </span>
                        <span
                          className={`gift-card__status${
                            opened ? ' gift-card__status--opened' : ''
                          }`}
                        >
                          {opened ? '已开启' : ready ? '待开启 · 可以打开' : '待开启'}
                        </span>
                      </span>

                      <span className="gift-card__body">
                        <GiftBoxSprite variant={gift.box} width={56} />
                        <span className="gift-card__info">
                          <span className="gift-card__title">{gift.title}</span>
                          <span className="gift-card__meta">
                            {nameOf(world, gift.fromId)} → {nameOf(world, gift.toId)}
                          </span>
                          <span className="gift-card__date">
                            {opened
                              ? `${formatDate(gift.openedAt)} 开启`
                              : `${formatDateTime(gift.opensAt)} 开启`}
                          </span>
                        </span>
                      </span>

                      {!opened && (
                        <span className="gift-card__countdown">
                          {remainingLabel(gift.opensAt)}
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {mode === 'detail' && selected && (
        <div className="gift-detail-wrap">
          <PixelButton
            variant="ghost"
            size="sm"
            onClick={backToList}
            aria-label="返回礼物列表"
          >
            ← 返回礼物
          </PixelButton>

          <PixelCard
            as="article"
            className={`gift-detail${celebrating ? ' gift-detail--celebrating' : ''}`}
            aria-label={`礼物：${selected.title}`}
          >
            <div className="gift-detail__stage">
              {celebrating && (
                <div className="gift-sparks" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                  <span />
                  <span />
                </div>
              )}

              <div className="gift-detail__box">
                <GiftBoxSprite variant={selected.box} width={160} />
              </div>

              {selected.openedAt && (
                <div className="gift-detail__reveal">
                  <GiftItemSprite item={selected.item} width={64} />
                  <span>{ITEM_LABEL[selected.item] ?? '一份小礼物'}</span>
                </div>
              )}
            </div>

            <p className="gift-detail__meta">
              {nameOf(world, selected.fromId)} → {nameOf(world, selected.toId)} ·{' '}
              {formatDateTime(selected.opensAt)} 开启
            </p>

            <h2 className="gift-detail__title">{selected.title}</h2>

            <p className="gift-detail__message">“{selected.message}”</p>

            {selected.openedAt ? (
              <p className="gift-detail__opened">
                已于 {formatDate(selected.openedAt)} 打开 · 这份心意已经收到啦
              </p>
            ) : (
              <div className="gift-detail__open">
                <p className="gift-detail__wait" id="gift-wait-reason">
                  {selected.toId !== me?.id
                    ? '这是你寄出的礼物，等对方在开启日打开吧。'
                    : canOpenGift(selected)
                      ? '已经到了开启的日子，可以打开啦。'
                      : `${remainingLabel(selected.opensAt)}，到达开启时间后才能打开。`}
                </p>
                <PixelButton
                  onClick={() => openGift(selected)}
                  disabled={!canOpenGift(selected) || opening}
                  aria-label={`开启礼物：${selected.title}`}
                  aria-describedby="gift-wait-reason"
                >
                  {opening ? '正在打开…' : '开启礼物'}
                </PixelButton>
              </div>
            )}
          </PixelCard>
        </div>
      )}

      {mode === 'compose' && (
        <PixelCard className="gift-compose">
          <h2 className="gift-compose__title">准备一份礼物</h2>

          <form className="gift-form" onSubmit={sendGift} noValidate>
            <div className="gift-form__field">
              <label htmlFor="gift-to">送给</label>
              <select
                id="gift-to"
                className="gift-form__select"
                value={form.toId}
                onChange={(event) => updateField('toId', event.target.value)}
                disabled={sending}
              >
                <option value={other?.id}>{other?.name}</option>
              </select>
            </div>

            <fieldset className="gift-form__group" disabled={sending}>
              <legend>礼物内容</legend>
              <div className="gift-options">
                {ITEMS.map((option) => (
                  <label
                    key={option.key}
                    className={`gift-option${form.item === option.key ? ' is-active' : ''}`}
                  >
                    <input
                      type="radio"
                      name="gift-item"
                      value={option.key}
                      checked={form.item === option.key}
                      onChange={() => updateField('item', option.key)}
                      className="gift-form__sr"
                    />
                    <span className="gift-option__icon" aria-hidden="true">
                      <GiftItemSprite item={option.key} width={26} />
                    </span>
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset className="gift-form__group" disabled={sending}>
              <legend>礼盒外观</legend>
              <div className="gift-options">
                {BOXES.map((option) => (
                  <label
                    key={option.key}
                    className={`gift-option${form.box === option.key ? ' is-active' : ''}`}
                  >
                    <input
                      type="radio"
                      name="gift-box"
                      value={option.key}
                      checked={form.box === option.key}
                      onChange={() => updateField('box', option.key)}
                      className="gift-form__sr"
                    />
                    <span className="gift-option__box" aria-hidden="true">
                      <GiftBoxSprite variant={option.key} width={26} />
                    </span>
                    <span>{option.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="gift-form__field">
              <label htmlFor="gift-message">留言</label>
              <textarea
                id="gift-message"
                ref={messageRef}
                rows={4}
                className="gift-form__textarea"
                value={form.message}
                maxLength={1000}
                placeholder="想对 TA 说的话，会一起装进礼物里"
                aria-invalid={Boolean(errors.message)}
                aria-describedby={errors.message ? 'gift-message-error' : undefined}
                onChange={(event) => updateField('message', event.target.value)}
                disabled={sending}
              />
              {errors.message && (
                <p id="gift-message-error" className="gift-form__error" role="alert">
                  {errors.message}
                </p>
              )}
            </div>

            <div className="gift-form__field">
              <label htmlFor="gift-open-at">开启日期</label>
              <input
                id="gift-open-at"
                type="datetime-local"
                className="gift-form__input"
                min={MIN_OPEN_TIME}
                value={form.opensAt}
                aria-invalid={Boolean(errors.opensAt)}
                aria-describedby={errors.opensAt ? 'gift-open-at-error' : 'gift-open-at-hint'}
                onChange={(event) => updateField('opensAt', event.target.value)}
                disabled={sending}
              />
              <p id="gift-open-at-hint" className="gift-form__hint">
                最早可以设置为明天，也可以选一个更远的日子。
              </p>
              {errors.opensAt && (
                <p id="gift-open-at-error" className="gift-form__error" role="alert">
                  {errors.opensAt}
                </p>
              )}
            </div>

            <div className="gift-form__actions">
              <PixelButton type="submit" disabled={sending}>
                {sending ? '正在送出…' : '送出这份礼物'}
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

export default GiftsPage
