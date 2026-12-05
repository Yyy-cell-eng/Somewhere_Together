import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import './OnboardingPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import { HeartSprite, HouseSprite } from '../components/sprites/SceneSprites.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'

function detectedTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function timezoneOptions() {
  const detected = detectedTimezone()
  let values = []

  try {
    values = Intl.supportedValuesOf('timeZone')
  } catch {
    values = [
      'UTC',
      'Asia/Shanghai',
      'Asia/Tokyo',
      'Asia/Singapore',
      'Europe/London',
      'Europe/Paris',
      'America/New_York',
      'America/Los_Angeles',
      'Australia/Sydney',
    ]
  }

  return [...new Set([detected, ...values])]
}

const TIMEZONE_OPTIONS = timezoneOptions()

const RPC_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  invalid_world_name: 'World 名称需要是 1–40 个字符。',
  invalid_timezone: '时区无效，请重新选择。',
  world_creation_failed: '创建 World 没有完成，请稍后再试。',
  invite_not_found: '没有找到这个邀请码，请检查后再试。',
  world_archived: '这个 World 已经归档，无法再加入。',
  invite_revoked: '这个邀请码已经被撤销。',
  invite_already_used: '这个邀请码已经被使用过了。',
  invite_expired: '这个邀请码已经过期。',
  world_full: '这个 World 已经满员了，暂时不能再加入。',
  invite_not_available: '这个邀请码当前不可用，请稍后再试。',
  join_failed: '加入 World 没有完成，请稍后再试。',
}

function friendlyRpcError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(RPC_MESSAGES).find((item) => raw.includes(item))
  if (code) return RPC_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '操作没有完成，请稍后再试。'
}

function OnboardingPage() {
  const { loading, error: worldError, selectWorld } = useWorld()
  const { session } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [mode, setMode] = useState('create')
  const [worldName, setWorldName] = useState('')
  const [code, setCode] = useState('')
  const [timezone, setTimezone] = useState(detectedTimezone)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(location.state?.worldError ?? null)
  const [success, setSuccess] = useState(null)

  useEffect(() => {
    if (!success) return undefined
    const timer = setTimeout(() => navigate('/', { replace: true }), 900)
    return () => clearTimeout(timer)
  }, [success, navigate])

  if (loading && !success) {
    return (
      <section className="page onboarding-loading" role="status" aria-live="polite">
        <p className="page__text">正在打开你们的小世界…</p>
      </section>
    )
  }

  function switchMode(nextMode) {
    if (submitting) return
    setMode(nextMode)
    setError(null)
  }

  async function enterWorld(worldId, message) {
    if (!session) {
      throw new Error('登录状态已失效，请重新登录后再试。')
    }

    const nextWorld = await selectWorld(worldId)
    setSuccess(message.replace('{name}', nextWorld.name))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting || success) return

    setError(null)
    setSubmitting(true)

    try {
      if (mode === 'create') {
        const trimmedName = worldName.trim()
        if (!trimmedName || trimmedName.length > 40) {
          setError('World 名称需要是 1–40 个字符。')
          return
        }

        const { data, error: rpcError } = await supabase.rpc('create_world', {
          p_name: trimmedName,
          p_timezone: timezone,
        })

        if (rpcError) {
          setError(friendlyRpcError(rpcError))
          return
        }

        if (!data?.success || !data.world_id) {
          setError('创建 World 没有返回有效结果，请稍后再试。')
          return
        }

        await enterWorld(data.world_id, '「{name}」创建好了，正在进入…')
      } else {
        const trimmedCode = code.trim().toLowerCase()
        if (!trimmedCode) {
          setError('请先输入邀请码。')
          return
        }

        const { data, error: rpcError } = await supabase.rpc('join_world', {
          p_code: trimmedCode,
        })

        if (rpcError) {
          setError(friendlyRpcError(rpcError))
          return
        }

        if (!data?.success || !data.world_id) {
          setError('加入 World 没有返回有效结果，请稍后再试。')
          return
        }

        await enterWorld(data.world_id, '已经加入「{name}」，正在进入…')
      }
    } catch (submitError) {
      setError(submitError.message || '操作没有完成，请稍后再试。')
    } finally {
      setSubmitting(false)
    }
  }

  if (success) {
    return (
      <main className="onboarding">
        <div className="onboarding__brand">
          <span className="onboarding__mark" aria-hidden="true" />
          <p className="onboarding__brand-name">Somewhere Together</p>
        </div>

        <PixelCard tone="cream" className="onboarding__card onboarding__card--success">
          <HeartSprite width={40} className="onboarding__success-heart" />
          <p className="onboarding__eyebrow">Your little world</p>
          <h1 className="onboarding__title">欢迎回家</h1>
          <p className="onboarding__lead" role="status" aria-live="polite">
            {success}
          </p>
        </PixelCard>
      </main>
    )
  }

  return (
    <main className="onboarding">
      <HouseSprite width={54} className="onboarding__decor onboarding__decor--house" />
      <HeartSprite width={18} className="onboarding__decor onboarding__decor--heart" />

      <div className="onboarding__brand">
        <span className="onboarding__mark" aria-hidden="true" />
        <p className="onboarding__brand-name">Somewhere Together</p>
      </div>

      <PixelCard tone="paper" className="onboarding__card">
        <p className="onboarding__eyebrow">A world for two</p>
        <h1 className="onboarding__title">先找到你们的小世界</h1>
        <p className="onboarding__lead">
          创建一个新的 World，或用对方发来的邀请码加入。
          一个账号可以加入多个 World，这次只先进入其中一个。
        </p>

        <div className="onboarding__tabs" role="tablist" aria-label="创建或加入 World">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'create'}
            className={`onboarding__tab${mode === 'create' ? ' onboarding__tab--active' : ''}`}
            onClick={() => switchMode('create')}
            disabled={submitting}
          >
            创建 World
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'join'}
            className={`onboarding__tab${mode === 'join' ? ' onboarding__tab--active' : ''}`}
            onClick={() => switchMode('join')}
            disabled={submitting}
          >
            使用邀请码
          </button>
        </div>

        {(error || worldError) && (
          <p className="onboarding__error" role="alert">
            {error || worldError}
          </p>
        )}

        <form className="onboarding__form" onSubmit={handleSubmit}>
          {mode === 'create' ? (
            <>
              <label className="onboarding__field">
                <span className="onboarding__label">World 名称</span>
                <input
                  type="text"
                  value={worldName}
                  onChange={(event) => {
                    setWorldName(event.target.value)
                    if (error) setError(null)
                  }}
                  placeholder="例如：我们的秘密花园"
                  maxLength={40}
                  autoComplete="off"
                  disabled={submitting}
                  required
                />
              </label>

              <label className="onboarding__field">
                <span className="onboarding__label">时区</span>
                <select
                  value={timezone}
                  onChange={(event) => setTimezone(event.target.value)}
                  disabled={submitting}
                >
                  {TIMEZONE_OPTIONS.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
                <span className="onboarding__hint">
                  会自动使用你所在设备的时区，也可以手动选择。
                </span>
              </label>
            </>
          ) : (
            <label className="onboarding__field">
              <span className="onboarding__label">邀请码</span>
              <input
                type="text"
                value={code}
                onChange={(event) => {
                  setCode(event.target.value)
                  if (error) setError(null)
                }}
                placeholder="粘贴 32 位邀请码"
                maxLength={32}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                disabled={submitting}
                required
              />
              <span className="onboarding__hint">
                邀请码区分大小写也不必担心，这里会自动转成小写再提交。
              </span>
            </label>
          )}

          <PixelButton type="submit" block disabled={submitting}>
            {submitting
              ? mode === 'create'
                ? '正在创建…'
                : '正在加入…'
              : mode === 'create'
                ? '创建并进入'
                : '加入并进入'}
          </PixelButton>
        </form>

        <p className="onboarding__note">
          创建后你会先独自进入小世界；把邀请码发给对方，就能一起照顾它。
        </p>
      </PixelCard>
    </main>
  )
}

export default OnboardingPage
