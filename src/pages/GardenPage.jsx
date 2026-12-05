import { useCallback, useEffect, useState } from 'react'
import './pages.css'
import './GardenPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import {
  PlantSprite,
  SunSprite,
  CloudSprite,
  StarSprite,
  HeartSprite,
} from '../components/sprites/SceneSprites.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'
import { useWorldRealtime } from '../hooks/useWorldRealtime.js'

const STAGES = [
  { key: 'seed', label: '种子', threshold: 0 },
  { key: 'sprout', label: '发芽', threshold: 3 },
  { key: 'small', label: '幼苗', threshold: 6 },
  { key: 'growing', label: '成长中', threshold: 9 },
  { key: 'bloom', label: '开花', threshold: 12 },
]

const SPECIES = [
  { key: 'daisy', label: '小雏菊' },
  { key: 'tulip', label: '郁金香' },
  { key: 'sunflower', label: '向日葵' },
  { key: 'lavender', label: '薰衣草' },
]

const SPECIES_LABEL = Object.fromEntries(SPECIES.map((item) => [item.key, item.label]))

const MAX_CARE = 20
const LOCK_MS = 1100
const FEEDBACK_MS = 2400

const STATUS_TEXT = {
  seed: '刚刚种下，安静地等待发芽。',
  sprout: '冒出了小芽，正在努力长大。',
  small: '长出了叶子，需要多一点照顾。',
  growing: '快要开花了，再坚持一下。',
  bloom: '已经开花啦，谢谢你们一直照顾它。',
}

const PLANT_ERROR_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  world_not_found: '找不到这个 World。',
  not_world_member: '你已经不是这个 World 的成员了。',
  world_archived: '这个 World 已经归档，不能再照顾植物。',
  invalid_plant_name: '植物名字需要是 1–24 个字符。',
  invalid_plant_species: '请选择有效的植物类型。',
  plant_already_exists: '这个 World 已经有一株植物了。',
  plant_not_found: '这株植物已经不存在了。',
  invalid_plant_action: '不支持的照顾操作。',
  plant_care_limit_reached: '这株植物已经满状态啦，休息一下也很好。',
  plant_care_failed: '照顾植物没有完成，请稍后再试。',
}

function friendlyPlantError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(PLANT_ERROR_MESSAGES).find((item) => raw.includes(item))
  if (code) return PLANT_ERROR_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '操作没有完成，请稍后再试。'
}

function stageInfo(key) {
  return STAGES.find((item) => item.key === key) ?? STAGES[0]
}

function normalizePlant(row) {
  return {
    id: row.id,
    worldId: row.world_id,
    nickname: row.nickname,
    speciesKey: row.species_key,
    stage: row.stage,
    carePoints: row.care_points,
    plantedAt: row.planted_at,
    lastWateredAt: row.last_watered_at,
    lastFertilizedAt: row.last_fertilized_at,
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

function DecorSprite({ spriteKey, width = 36 }) {
  if (spriteKey === 'heart') return <HeartSprite width={width} />
  if (spriteKey === 'cloud') return <CloudSprite small className="garden-decor__cloud" />
  if (spriteKey === 'flower') return <PlantSprite stage="bloom" width={width} />
  return <StarSprite width={width} />
}
function GardenHeader() {
  return (
    <>
      <p className="page__eyebrow">Garden</p>
      <h1 className="page__title">Our Garden</h1>
      <p className="page__text">一盆一起养大的植物，每一次浇水与施肥都算数。</p>
    </>
  )
}

function GardenLoading() {
  return (
    <section className="page">
      <GardenHeader />
      <PixelCard tone="cream" className="garden-state">
        <p className="page__text" role="status" aria-live="polite">
          正在打开你们的花园…
        </p>
      </PixelCard>
    </section>
  )
}

function GardenError({ message, onRetry }) {
  return (
    <section className="page">
      <GardenHeader />
      <PixelCard tone="cream" className="garden-state">
        <p className="garden-error" role="alert">
          {message}
        </p>
        <PixelButton onClick={onRetry}>重新加载</PixelButton>
      </PixelCard>
    </section>
  )
}

function GardenEmptyState({ world, onPlanted }) {
  const [nickname, setNickname] = useState('')
  const [speciesKey, setSpeciesKey] = useState('daisy')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  async function handlePlant(event) {
    event.preventDefault()
    if (submitting) return

    const trimmedName = nickname.trim()
    if (!trimmedName || trimmedName.length > 24) {
      setError('植物名字需要是 1–24 个字符。')
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('plant_seed', {
        p_world_id: world.id,
        p_nickname: trimmedName,
        p_species_key: speciesKey,
      })

      if (rpcError) {
        setError(friendlyPlantError(rpcError))
        return
      }

      if (!data?.plant) {
        setError('种下植物没有返回有效结果，请稍后再试。')
        return
      }

      onPlanted(normalizePlant(data.plant))
    } catch {
      setError('网络连接失败，请检查网络后重试。')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="page">
      <GardenHeader />

      <div className="garden-grid">
        <PixelCard tone="cream" className="garden-stage">
          <div className="garden-scene">
            <SunSprite className="garden-scene__sun" />
            <CloudSprite small className="garden-scene__cloud" />
            <div className="garden-scene__ground" aria-hidden="true" />
            <div className="garden-empty-plant" aria-hidden="true">
              <PlantSprite stage="seed" width={110} />
            </div>
          </div>
          <p className="garden-stage__caption">
            「{world.name}」的花盆还在等第一颗种子。
          </p>
        </PixelCard>

        <PixelCard className="garden-panel">
          <div className="garden-panel__head">
            <h2 className="garden-panel__name">种下第一株</h2>
            <span className="garden-panel__badge">空花盆</span>
          </div>

          <p className="garden-panel__status">
            给它取一个名字，选一种喜欢的植物。种下后，你们会一起照顾它。
          </p>

          {error && (
            <p className="garden-error" role="alert">
              {error}
            </p>
          )}

          <form className="garden-plant-form" onSubmit={handlePlant}>
            <label className="garden-field">
              <span className="garden-field__label">植物名字</span>
              <input
                type="text"
                value={nickname}
                onChange={(event) => {
                  setNickname(event.target.value)
                  if (error) setError(null)
                }}
                placeholder="例如：小芽"
                maxLength={24}
                autoComplete="off"
                disabled={submitting}
                required
              />
            </label>

            <label className="garden-field">
              <span className="garden-field__label">植物类型</span>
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
              {submitting ? '正在种下…' : '种下植物'}
            </PixelButton>
          </form>

          <p className="garden-hint">
            每个 World 当前展示一株植物；种下后两位成员都能看到并照顾它。
          </p>
        </PixelCard>
      </div>

      <PixelCard className="garden-stages">
        <h2 className="garden-section__title">成长阶段</h2>
        <ol className="stage-list">
          {STAGES.map((item, index) => (
            <li
              key={item.key}
              className={`stage-list__item${index === 0 ? ' stage-list__item--active' : ''}`}
            >
              <PlantSprite stage={item.key} width={40} />
              <span className="stage-list__label">{item.label}</span>
            </li>
          ))}
        </ol>
      </PixelCard>
    </section>
  )
}

function GardenPage() {
  const { world } = useWorld()
  const { user } = useAuth()
  const [plant, setPlant] = useState(null)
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
          .from('garden_decorations')
          .select('key, name, description, unlock_care_points, sprite_key, sort_order')
          .order('sort_order', { ascending: true }),
        supabase
          .from('world_garden_decorations')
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
  const loadGarden = useCallback(async () => {
    setLoading(true)
    setError(null)

    const { data: plantRows, error: plantError } = await supabase
      .from('plants')
      .select(
        'id, world_id, nickname, species_key, stage, care_points, planted_at, last_watered_at, last_fertilized_at, last_cared_by, last_cared_at',
      )
      .eq('world_id', world.id)
      .maybeSingle()

    if (plantError) {
      setError('读取花园失败，请稍后再试。')
      setPlant(null)
      setLoading(false)
      return
    }

    if (!plantRows) {
      setPlant(null)
      setHistory([])
      setLoading(false)
      return
    }

    setPlant(normalizePlant(plantRows))
    await loadDecorations()

    const { data: logRows, error: logError } = await supabase
      .from('plant_care_logs')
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
    loadGarden()
  }, [loadGarden])

  useWorldRealtime('plants', world.id, loadGarden)
  useWorldRealtime('plant_care_logs', world.id, loadGarden)
  useWorldRealtime('world_garden_decorations', world.id, loadGarden)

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

  async function care(type) {
    if (busy || !plant || plant.carePoints >= MAX_CARE) return

    const previousStage = plant.stage
    setBusy(type)
    setFeedback(null)

    try {
      const { data, error: rpcError } = await supabase.rpc('care_for_plant', {
        p_plant_id: plant.id,
        p_action: type,
      })

      if (rpcError) {
        setFeedback({ tone: 'error', text: friendlyPlantError(rpcError) })
        setBusy(null)
        return
      }

      if (!data?.plant) {
        setFeedback({ tone: 'error', text: '照顾植物没有返回有效结果，请稍后再试。' })
        setBusy(null)
        return
      }

      const nextPlant = normalizePlant(data.plant)
      setPlant(nextPlant)
      setActionSeq((seq) => seq + 1)
      await loadDecorations()

      if (data.log) {
        setHistory((list) => [normalizeLog(data.log), ...list].slice(0, 8))
      }

      const grew = nextPlant.stage !== previousStage
      const actionText = type === 'water' ? '浇了水' : '施了肥'
      const nextStage = stageInfo(nextPlant.stage)

      setFeedback({
        tone: 'success',
        text: `${me.name} 给「${nextPlant.nickname}」${actionText} +1 照顾值${
          grew ? `，进入「${nextStage.label}」阶段` : ''
        }`,
      })
    } catch {
      setFeedback({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
      setBusy(null)
    }
  }

  async function selectDecoration(key) {
    if (decorBusy || !unlockedDecorations.includes(key)) return
    setDecorBusy(true)
    const { data, error: rpcError } = await supabase.rpc('select_garden_decoration', {
      p_world_id: world.id,
      p_decoration_key: key,
    })
    if (!rpcError && data?.success) {
      setSelectedDecoration(key)
      setFeedback({ tone: 'success', text: '花园装饰已经换好啦。' })
    } else {
      setFeedback({ tone: 'error', text: '更换装饰失败，请稍后再试。' })
    }
    setDecorBusy(false)
  }
  function handlePlanted(nextPlant) {
    setPlant(nextPlant)
    setHistory([])
    setError(null)
    setFeedback({ tone: 'success', text: `「${nextPlant.nickname}」已经种下啦。` })
  }

  if (loading) return <GardenLoading />
  if (error) return <GardenError message={error} onRetry={loadGarden} />
  if (!plant) return <GardenEmptyState world={world} onPlanted={handlePlanted} />

  const stage = stageInfo(plant.stage)
  const stageIndex = STAGES.findIndex((item) => item.key === stage.key)
  const atMax = plant.carePoints >= MAX_CARE
  const speciesLabel = SPECIES_LABEL[plant.speciesKey] ?? plant.speciesKey

  return (
    <section className="page">
      <GardenHeader />

      <div className="garden-grid">
        <PixelCard tone="cream" className="garden-stage">
          <div className="garden-scene">
            <SunSprite className="garden-scene__sun" />
            <CloudSprite small className="garden-scene__cloud" />
            <div className="garden-scene__ground" aria-hidden="true" />

            <div
              key={actionSeq}
              className={`garden-plant${busy ? ' garden-plant--pop' : ''}`}
            >
              <PlantSprite
                stage={stage.key}
                width={168}
                label={`${plant.nickname}，当前阶段：${stage.label}`}
              />
            </div>

            {selectedDecoration && (() => {
              const decor = decorations.find((item) => item.key === selectedDecoration)
              return decor ? (
                <div className="garden-decor" aria-label={`当前装饰：${decor.name}`}>
                  <DecorSprite spriteKey={decor.sprite_key} width={34} />
                </div>
              ) : null
            })()}

            {busy === 'water' && (
              <div className="garden-drops" aria-hidden="true">
                <span />
                <span />
                <span />
              </div>
            )}

            {busy === 'fertilize' && (
              <div className="garden-sparks" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </div>
            )}
          </div>

          <p className="garden-stage__caption">
            花盆里的「{plant.nickname}」今天也在这里。
          </p>
        </PixelCard>

        <PixelCard className="garden-panel">
          <div className="garden-panel__head">
            <h2 className="garden-panel__name">{plant.nickname}</h2>
            <span className="garden-panel__badge">{stage.label}</span>
          </div>

          <p className="garden-panel__status">
            {speciesLabel} · {STATUS_TEXT[stage.key]}
          </p>

          <div className="garden-meter">
            <div className="garden-meter__row">
              <span>Care points</span>
              <span>
                {plant.carePoints} / {MAX_CARE}
              </span>
            </div>
            <div
              className="garden-meter__track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={MAX_CARE}
              aria-valuenow={plant.carePoints}
              aria-label="植物照顾值"
            >
              <span
                className="garden-meter__fill"
                style={{ width: `${(plant.carePoints / MAX_CARE) * 100}%` }}
              />
            </div>
          </div>

          <p className="garden-last">
            上次浇水：{formatRelative(plant.lastWateredAt)}
            <br />
            上次施肥：{formatRelative(plant.lastFertilizedAt)}
          </p>

          <div className="garden-actions">
            <PixelButton
              onClick={() => care('water')}
              disabled={busy !== null || atMax}
              aria-label={`给${plant.nickname}浇水`}
            >
              浇水
            </PixelButton>
            <PixelButton
              variant="butter"
              onClick={() => care('fertilize')}
              disabled={busy !== null || atMax}
              aria-label={`给${plant.nickname}施肥`}
            >
              施肥
            </PixelButton>
          </div>

          <p className="garden-hint">
            {atMax ? '已经满状态，休息一下也很好。' : '每次照顾 +1，最多 20 点。'}
          </p>

          <p
            className={`garden-feedback${feedback?.tone === 'error' ? ' garden-feedback--error' : ''}`}
            role="status"
            aria-live="polite"
          >
            {feedback?.text ?? ''}
          </p>
        </PixelCard>
      </div>

      <PixelCard className="garden-stages">
        <h2 className="garden-section__title">成长阶段</h2>
        <ol className="stage-list">
          {STAGES.map((item, index) => {
            const isActive = index === stageIndex
            const isDone = index < stageIndex
            return (
              <li
                key={item.key}
                className={`stage-list__item${isActive ? ' stage-list__item--active' : ''}${
                  isDone ? ' stage-list__item--done' : ''
                }`}
              >
                <PlantSprite stage={item.key} width={40} />
                <span className="stage-list__label">{item.label}</span>
              </li>
            )
          })}
        </ol>
      </PixelCard>

      <PixelCard className="garden-collection">
        <div className="garden-collection__head">
          <div>
            <h2 className="garden-section__title">花园收藏</h2>
            <p className="garden-collection__note">
              随着照顾值增加，花园会慢慢出现新的装饰。
            </p>
          </div>
          <span className="garden-collection__count">
            {unlockedDecorations.length} / {decorations.length}
          </span>
        </div>

        <ul className="garden-decor-list">
          {decorations.map((decor) => {
            const unlocked = unlockedDecorations.includes(decor.key)
            const selected = selectedDecoration === decor.key
            return (
              <li
                key={decor.key}
                className={`garden-decor-card${unlocked ? '' : ' garden-decor-card--locked'}${
                  selected ? ' garden-decor-card--selected' : ''
                }`}
              >
                <span className="garden-decor-card__sprite">
                  <DecorSprite spriteKey={decor.sprite_key} width={32} />
                </span>
                <span className="garden-decor-card__name">{decor.name}</span>
                <span className="garden-decor-card__desc">{decor.description}</span>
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
                  <span className="garden-decor-card__lock">
                    {decor.unlock_care_points} 点解锁
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      </PixelCard>
      <PixelCard className="garden-history">
        <h2 className="garden-section__title">照顾记录</h2>
        {history.length === 0 ? (
          <p className="garden-history__empty">还没有照顾记录，先去浇一次水吧。</p>
        ) : (
          <ul className="care-list">
            {history.map((item) => (
              <li key={item.id} className="care-item">
                <span className="care-item__dot" aria-hidden="true" />
                <span className="care-item__text">
                  {nameOf(world, item.actorId)}{' '}
                  {item.action === 'water' ? '浇了水' : '施了肥'}
                </span>
                <time className="care-item__time" dateTime={item.createdAt}>
                  {formatRelative(item.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
        <p className="garden-history__note">
          植物不会因为没人登录而枯萎，按照你们的节奏来就好。
        </p>
      </PixelCard>
    </section>
  )
}

export default GardenPage
