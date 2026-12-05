import { useCallback, useEffect, useState } from 'react'
import './pages.css'
import './PetPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import {
  PetSprite,
  CloudSprite,
  HeartSprite,
  BallSprite,
  StarSprite,
} from '../components/sprites/SceneSprites.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'
import { useWorldRealtime } from '../hooks/useWorldRealtime.js'

const STAGE_LABEL = {
  baby: '幼年',
  young: '少年',
  adult: '成年',
}

const SPECIES = [
  { key: 'cat', label: '小猫' },
  { key: 'dog', label: '小狗' },
  { key: 'bunny', label: '小兔' },
]

const SPECIES_LABEL = Object.fromEntries(SPECIES.map((item) => [item.key, item.label]))

const LOCK_MS = 1000
const FEEDBACK_MS = 2400

const PET_ERROR_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  world_not_found: '找不到这个 World。',
  not_world_member: '你已经不是这个 World 的成员了。',
  world_archived: '这个 World 已经归档，不能再照顾宠物。',
  invalid_pet_name: '宠物名字需要是 1–24 个字符。',
  invalid_pet_species: '请选择有效的宠物类型。',
  pet_already_exists: '这个 World 已经有一只宠物了。',
  pet_not_found: '这只宠物已经不存在了。',
  invalid_pet_action: '不支持的互动操作。',
  pet_already_full: '它已经吃饱啦，等会儿再喂吧。',
  pet_too_tired: '它有点累了，先让它休息一下吧。',
}

function friendlyPetError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(PET_ERROR_MESSAGES).find((item) => raw.includes(item))
  if (code) return PET_ERROR_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '操作没有完成，请稍后再试。'
}

function normalizePet(row) {
  return {
    id: row.id,
    worldId: row.world_id,
    name: row.name,
    speciesKey: row.species_key,
    stage: row.stage,
    careCount: row.care_count ?? 0,
    stats: {
      happiness: row.happiness,
      energy: row.energy,
      hunger: row.hunger,
    },
    adoptedAt: row.adopted_at,
    lastFedAt: row.last_fed_at,
    lastPlayedAt: row.last_played_at,
    lastPettedAt: row.last_petted_at,
    lastCaredBy: row.last_cared_by,
    lastCaredAt: row.last_cared_at,
  }
}

function normalizeLog(row) {
  return {
    id: row.id,
    actorId: row.actor_id,
    action: row.action,
    createdAt: row.created_at,
  }
}

function nameOf(world, id) {
  return world.members.find((member) => member.id === id)?.name ?? '有人'
}

function formatRelative(iso) {
  if (!iso) return '还没有'
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} 天前`
  const date = new Date(iso)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

function statusText(pet, stats) {
  if (stats.energy < 20) return `${pet.name} 有点困了，想靠在你身边打个盹。`
  if (stats.hunger > 70) return `${pet.name} 的肚子在咕咕叫，可能要吃点东西。`
  if (stats.happiness >= 85) return `${pet.name} 今天心情特别好，尾巴一直翘着。`
  if (stats.happiness < 30) return `${pet.name} 有点安静，陪它待一会儿吧。`
  return `${pet.name} 正趴在窗边，看起来很放松。`
}

function DecorSprite({ spriteKey, width = 34 }) {
  if (spriteKey === 'heart') return <HeartSprite width={width} />
  if (spriteKey === 'cloud') return <CloudSprite small width={width + 18} />
  if (spriteKey === 'star') return <StarSprite width={width} />
  return <BallSprite width={width} />
}
function PetHeader() {
  return (
    <>
      <p className="page__eyebrow">Our Pet</p>
      <h1 className="page__title">Our Little Friend</h1>
      <p className="page__text">一只一起照顾的小猫，喂饱、陪玩、摸摸它，就是很简单的一天。</p>
    </>
  )
}

function PetLoading() {
  return (
    <section className="page">
      <PetHeader />
      <PixelCard tone="cream" className="pet-state">
        <p className="page__text" role="status" aria-live="polite">
          正在打开小屋…
        </p>
      </PixelCard>
    </section>
  )
}

function PetError({ message, onRetry }) {
  return (
    <section className="page">
      <PetHeader />
      <PixelCard tone="cream" className="pet-state">
        <p className="pet-error" role="alert">
          {message}
        </p>
        <PixelButton onClick={onRetry}>重新加载</PixelButton>
      </PixelCard>
    </section>
  )
}

function PetAdoptState({ world, onAdopted }) {
  const [name, setName] = useState('')
  const [speciesKey, setSpeciesKey] = useState('cat')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  async function handleAdopt(event) {
    event.preventDefault()
    if (submitting) return

    const trimmedName = name.trim()
    if (!trimmedName || trimmedName.length > 24) {
      setError('宠物名字需要是 1–24 个字符。')
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('adopt_pet', {
        p_world_id: world.id,
        p_name: trimmedName,
        p_species_key: speciesKey,
      })

      if (rpcError) {
        setError(friendlyPetError(rpcError))
        return
      }

      if (!data?.pet) {
        setError('领养宠物没有返回有效结果，请稍后再试。')
        return
      }

      onAdopted(normalizePet(data.pet))
    } catch {
      setError('网络连接失败，请检查网络后重试。')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="page">
      <PetHeader />

      <div className="pet-grid">
        <PixelCard tone="cream" className="pet-stage">
          <div className="pet-scene">
            <div className="pet-scene__wall" aria-hidden="true" />
            <div className="pet-scene__window" aria-hidden="true">
              <CloudSprite small width={70} />
            </div>
            <div className="pet-scene__rug" aria-hidden="true" />
            <div className="pet-empty-pet" aria-hidden="true">
              <PetSprite mood="idle" width={120} />
            </div>
          </div>
          <p className="pet-stage__caption">
            「{world.name}」的小屋还在等一位新朋友。
          </p>
        </PixelCard>

        <PixelCard className="pet-panel">
          <div className="pet-panel__head">
            <h2 className="pet-panel__name">领养一只小伙伴</h2>
            <span className="pet-panel__badge">空小屋</span>
          </div>

          <p className="pet-panel__status">
            给它取一个名字，选一种喜欢的小动物。领养后，你们会一起照顾它。
          </p>

          {error && (
            <p className="pet-error" role="alert">
              {error}
            </p>
          )}

          <form className="pet-adopt-form" onSubmit={handleAdopt}>
            <label className="pet-field">
              <span className="pet-field__label">宠物名字</span>
              <input
                type="text"
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  if (error) setError(null)
                }}
                placeholder="例如：团子"
                maxLength={24}
                autoComplete="off"
                disabled={submitting}
                required
              />
            </label>

            <label className="pet-field">
              <span className="pet-field__label">宠物类型</span>
              <select
                value={speciesKey}
                onChange={(event) => setSpeciesKey(event.target.value)}
                disabled={submitting}
              >
                {SPECIES.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>

            <PixelButton type="submit" block disabled={submitting}>
              {submitting ? '正在领养…' : '领养宠物'}
            </PixelButton>
          </form>

          <p className="pet-hint">
            每个 World 当前展示一只宠物；领养后两位成员都能看到并照顾它。
          </p>
        </PixelCard>
      </div>

      <PixelCard className="pet-history">
        <h2 className="garden-section__title">照顾记录</h2>
        <p className="pet-history__empty">领养后，一起喂食、玩耍和抚摸的记录会出现在这里。</p>
        <p className="garden-history__note">
          慢慢来就好，它会一直在这里等你们。
        </p>
      </PixelCard>
    </section>
  )
}

function PetPage() {
  const { world } = useWorld()
  const { user } = useAuth()
  const [pet, setPet] = useState(null)
  const [history, setHistory] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)
  const [feedback, setFeedback] = useState(null)
  const [actionSeq, setActionSeq] = useState(0)
  const [decorations, setDecorations] = useState([])
  const [unlockedDecorations, setUnlockedDecorations] = useState([])
  const [selectedDecoration, setSelectedDecoration] = useState(null)
  const [decorBusy, setDecorBusy] = useState(false)

  const me = world.members.find((member) => member.id === user?.id) ?? world.members[0]

  const loadDecorations = useCallback(async () => {
    const [{ data: catalog, error: catalogError }, { data: unlocked, error: unlockError }] =
      await Promise.all([
        supabase
          .from('pet_decorations')
          .select('key, name, description, unlock_care_count, sprite_key, sort_order')
          .order('sort_order', { ascending: true }),
        supabase
          .from('world_pet_decorations')
          .select('decoration_key, selected')
          .eq('world_id', world.id),
      ])

    if (catalogError || unlockError) {
      setDecorations([])
      setUnlockedDecorations([])
      setSelectedDecoration(null)
      return
    }

    const unlockedRows = unlocked ?? []
    setDecorations(catalog ?? [])
    setUnlockedDecorations(unlockedRows.map((row) => row.decoration_key))
    setSelectedDecoration(
      unlockedRows.find((row) => row.selected)?.decoration_key ?? null,
    )
  }, [world.id])
  const loadPet = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true)
    setError(null)

    const { data: petRows, error: petError } = await supabase
      .from('pets')
      .select(
        'id, world_id, name, species_key, stage, care_count, happiness, energy, hunger, adopted_at, last_fed_at, last_played_at, last_petted_at, last_cared_by, last_cared_at',
      )
      .eq('world_id', world.id)
      .maybeSingle()

    if (petError) {
      setError('读取宠物失败，请稍后再试。')
      setPet(null)
      setLoading(false)
      return
    }

    if (!petRows) {
      setPet(null)
      setHistory([])
      setLoading(false)
      return
    }

    setPet(normalizePet(petRows))
    await loadDecorations()

    const { data: logRows, error: logError } = await supabase
      .from('pet_care_logs')
      .select('id, actor_id, action, created_at')
      .eq('world_id', world.id)
      .order('created_at', { ascending: false })
      .limit(8)

    if (!logError) {
      setHistory((logRows ?? []).map(normalizeLog))
    } else {
      setHistory([])
    }

    setLoading(false)
  }, [world.id])

  useEffect(() => {
    loadPet()
  }, [loadPet])

  useWorldRealtime('pets', world.id, loadPet)
  useWorldRealtime('pet_care_logs', world.id, loadPet)
  useWorldRealtime('world_pet_decorations', world.id, loadPet)

  useEffect(() => {
    if (!busy) return undefined
    const timer = setTimeout(() => setBusy(null), LOCK_MS)
    return () => clearTimeout(timer)
  }, [busy])

  useEffect(() => {
    if (!feedback) return undefined
    const timer = setTimeout(() => setFeedback(null), FEEDBACK_MS)
    return () => clearTimeout(timer)
  }, [feedback])

  async function interact(type) {
    if (busy || !pet) return

    if (type === 'feed' && pet.stats.hunger <= 0) {
      setFeedback({ tone: 'info', text: `${pet.name} 已经吃饱啦，等会儿再喂吧。` })
      return
    }

    if (type === 'play' && pet.stats.energy < 15) {
      setFeedback({ tone: 'info', text: `${pet.name} 有点累了，先让它休息一下吧。` })
      return
    }

    setBusy(type)
    setFeedback(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('care_for_pet', {
        p_pet_id: pet.id,
        p_action: type,
      })

      if (rpcError) {
        setFeedback({ tone: 'error', text: friendlyPetError(rpcError) })
        setBusy(null)
        return
      }

      if (!data?.pet) {
        setFeedback({ tone: 'error', text: '照顾宠物没有返回有效结果，请稍后再试。' })
        setBusy(null)
        return
      }

      const nextPet = normalizePet(data.pet)
      setPet(nextPet)
      setActionSeq((seq) => seq + 1)
      await loadPet(false)
      await loadDecorations()

      let text = ''
      if (type === 'feed') {
        text = `${me.name} 喂了${nextPet.name}，饥饿度 -18，心情 +2`
      } else if (type === 'play') {
        text = `${me.name} 陪${nextPet.name}玩了一会儿，心情 +8，精力 -12`
      } else {
        text = `${me.name} 抚摸了${nextPet.name}，心情 +6`
      }

      setFeedback({ tone: 'success', text })
    } catch {
      setFeedback({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
      setBusy(null)
    }
  }

  async function selectDecoration(key) {
    if (decorBusy || !unlockedDecorations.includes(key)) return
    setDecorBusy(true)
    const { data, error: rpcError } = await supabase.rpc('select_pet_decoration', {
      p_world_id: world.id,
      p_decoration_key: key,
    })
    if (!rpcError && data?.success) {
      setSelectedDecoration(key)
      setFeedback({ tone: 'success', text: '宠物装饰已经换好啦。' })
    } else {
      setFeedback({ tone: 'error', text: '更换装饰失败，请稍后再试。' })
    }
    setDecorBusy(false)
  }
  function handleAdopted(nextPet) {
    setPet(nextPet)
    setHistory([])
    setError(null)
    setFeedback({ tone: 'success', text: `${nextPet.name} 已经住进小屋啦。` })
  }

  if (loading) return <PetLoading />
  if (error) return <PetError message={error} onRetry={loadPet} />
  if (!pet) return <PetAdoptState world={world} onAdopted={handleAdopted} />

  const stageLabel = STAGE_LABEL[pet.stage] ?? '少年'
  const mood = pet.stats.happiness >= 70 ? 'happy' : 'idle'
  const isBusy = busy !== null
  const speciesLabel = SPECIES_LABEL[pet.speciesKey] ?? pet.speciesKey

  return (
    <section className="page">
      <PetHeader />

      <div className="pet-grid">
        <PixelCard tone="cream" className="pet-stage">
          <div className="pet-scene">
            <div className="pet-scene__wall" aria-hidden="true" />

            <div className="pet-scene__window" aria-hidden="true">
              <CloudSprite small width={70} />
            </div>

            <div className="pet-scene__rug" aria-hidden="true" />

            <div
              key={actionSeq}
              className={`pet-scene__pet${isBusy ? ' pet-scene__pet--bounce' : ''}`}
            >
              <PetSprite
                mood={mood}
                width={168}
                label={`${pet.name}，${stageLabel}，看起来${mood === 'happy' ? '很开心' : '很安静'}`}
              />
            </div>

            {selectedDecoration && (() => {
              const decor = decorations.find((item) => item.key === selectedDecoration)
              return decor ? (
                <div className="pet-decor" aria-label={`当前装饰：${decor.name}`}>
                  <DecorSprite spriteKey={decor.sprite_key} width={30} />
                </div>
              ) : null
            })()}

            {busy === 'play' && (
              <div className="pet-ball" aria-hidden="true">
                <BallSprite width={28} />
              </div>
            )}

            {busy === 'feed' && (
              <div className="pet-bowl" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            )}

            {busy === 'pet' && (
              <div className="pet-hearts" aria-hidden="true">
                <HeartSprite width={14} className="pet-hearts__one" />
                <HeartSprite width={12} className="pet-hearts__two" />
                <HeartSprite width={10} className="pet-hearts__three" />
              </div>
            )}
          </div>

          <p className="pet-stage__caption">
            {pet.name} · {stageLabel} · 正住在你们的小屋里
          </p>
        </PixelCard>

        <PixelCard className="pet-panel">
          <div className="pet-panel__head">
            <h2 className="pet-panel__name">{pet.name}</h2>
            <span className="pet-panel__badge">{stageLabel}</span>
          </div>

          <p className="pet-panel__status">
            {speciesLabel} · {statusText(pet, pet.stats)}
          </p>

          <div className="pet-stats">
            <div className="pet-stat">
              <div className="pet-stat__row">
                <span>Happiness · 心情</span>
                <span>{pet.stats.happiness}</span>
              </div>
              <div
                className="pet-stat__track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pet.stats.happiness}
                aria-label="心情"
              >
                <span
                  className="pet-stat__fill pet-stat__fill--happy"
                  style={{ width: `${pet.stats.happiness}%` }}
                />
              </div>
            </div>

            <div className="pet-stat">
              <div className="pet-stat__row">
                <span>Energy · 精力</span>
                <span>{pet.stats.energy}</span>
              </div>
              <div
                className="pet-stat__track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pet.stats.energy}
                aria-label="精力"
              >
                <span
                  className="pet-stat__fill pet-stat__fill--energy"
                  style={{ width: `${pet.stats.energy}%` }}
                />
              </div>
            </div>

            <div className="pet-stat">
              <div className="pet-stat__row">
                <span>Hunger · 饥饿度（越低越舒服）</span>
                <span>{pet.stats.hunger}</span>
              </div>
              <div
                className="pet-stat__track"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pet.stats.hunger}
                aria-label="饥饿度"
              >
                <span
                  className="pet-stat__fill pet-stat__fill--hunger"
                  style={{ width: `${pet.stats.hunger}%` }}
                />
              </div>
            </div>
          </div>

          <p className="pet-last">
            上次喂食：{formatRelative(pet.lastFedAt)}
            <br />
            上次玩耍：{formatRelative(pet.lastPlayedAt)}
            <br />
            上次抚摸：{formatRelative(pet.lastPettedAt)}
          </p>

          <div className="pet-actions">
            <PixelButton
              onClick={() => interact('feed')}
              disabled={isBusy}
              aria-label={`喂${pet.name}`}
            >
              喂食
            </PixelButton>
            <PixelButton
              variant="sky"
              onClick={() => interact('play')}
              disabled={isBusy}
              aria-label={`陪${pet.name}玩`}
            >
              玩耍
            </PixelButton>
            <PixelButton
              variant="pink"
              onClick={() => interact('pet')}
              disabled={isBusy}
              aria-label={`抚摸${pet.name}`}
            >
              抚摸
            </PixelButton>
          </div>

          <p className="pet-hint">
            两位成员共享同一只{speciesLabel}；{pet.name} 不会因为没人陪而生病。
          </p>

          <p
            className={`pet-feedback${feedback?.tone === 'error' ? ' pet-feedback--error' : ''}`}
            role="status"
            aria-live="polite"
          >
            {feedback?.text ?? ''}
          </p>
        </PixelCard>
      </div>

      <PixelCard className="pet-collection">
        <div className="pet-collection__head">
          <div>
            <h2 className="pet-section__title">宠物收藏</h2>
            <p className="pet-collection__note">
              每多照顾一次，就会解锁一件新的小装饰。
            </p>
          </div>
          <span className="pet-collection__count">
            {unlockedDecorations.length} / {decorations.length}
          </span>
        </div>

        <ul className="pet-decor-list">
          {decorations.map((decor) => {
            const unlocked = unlockedDecorations.includes(decor.key)
            const selected = selectedDecoration === decor.key
            return (
              <li
                key={decor.key}
                className={`pet-decor-card${unlocked ? '' : ' pet-decor-card--locked'}${
                  selected ? ' pet-decor-card--selected' : ''
                }`}
              >
                <span className="pet-decor-card__sprite">
                  <DecorSprite spriteKey={decor.sprite_key} width={30} />
                </span>
                <span className="pet-decor-card__name">{decor.name}</span>
                <span className="pet-decor-card__desc">{decor.description}</span>
                {unlocked ? (
                  <PixelButton
                    variant={selected ? 'ghost' : 'butter'}
                    size="sm"
                    onClick={() => selectDecoration(decor.key)}
                    disabled={decorBusy || selected}
                  >
                    {selected ? '使用中' : '使用'}
                  </PixelButton>
                ) : (
                  <span className="pet-decor-card__lock">
                    {decor.unlock_care_count} 次照顾解锁
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </PixelCard>
      <PixelCard className="pet-history">
        <h2 className="garden-section__title">照顾记录</h2>
        {history.length === 0 ? (
          <p className="pet-history__empty">还没有照顾记录，先去喂一次吧。</p>
        ) : (
          <ul className="care-list">
            {history.map((item) => (
              <li key={item.id} className="care-item">
                <span className="care-item__dot" aria-hidden="true" />
                <span className="care-item__text">
                  {nameOf(world, item.actorId)}{' '}
                  {item.action === 'feed'
                    ? `喂了${pet.name}`
                    : item.action === 'play'
                      ? `陪${pet.name}玩了`
                      : `抚摸了${pet.name}`}
                </span>
                <time className="care-item__time" dateTime={item.createdAt}>
                  {formatRelative(item.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
        <p className="garden-history__note">
          慢慢来就好，{pet.name} 会一直在这里等你们。
        </p>
      </PixelCard>
    </section>
  )
}

export default PetPage
