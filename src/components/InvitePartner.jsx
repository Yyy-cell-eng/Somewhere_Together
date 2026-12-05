import { useEffect, useRef, useState } from 'react'
import './InvitePartner.css'
import PixelButton from './ui/PixelButton.jsx'
import PixelCard from './ui/PixelCard.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'

const INVITE_ERROR_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  world_not_found: '找不到这个 World。',
  not_world_member: '你已经不是这个 World 的成员了。',
  world_archived: '这个 World 已经归档，不能再邀请伙伴。',
  world_invite_limit_reached: '这个 World 的有效邀请已经达到 10 个上限。',
  invite_code_generation_unavailable: '邀请码生成服务暂时不可用，请稍后再试。',
  invite_code_generation_failed: '邀请码生成失败，请稍后再试。',
  invite_creation_failed: '邀请没有创建成功，请稍后再试。',
}

function friendlyInviteError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(INVITE_ERROR_MESSAGES).find((item) => raw.includes(item))
  if (code) return INVITE_ERROR_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '邀请码没有生成成功，请稍后再试。'
}

function pad(value) {
  return String(value).padStart(2, '0')
}

function formatDateTime(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '未知时间'
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`
}

function expiresLabel(iso) {
  if (!iso) return '未知'
  if (new Date(iso).getTime() <= Date.now()) return '已过期，请生成新的邀请码'
  return formatDateTime(iso)
}

function InvitePartner() {
  const { world } = useWorld()
  const { user } = useAuth()
  const me = world.members.find((member) => member.id === user?.id)
  const hasPartner = world.members.some(
    (member) => member.role === 'partner' && !member.pending,
  )

  const [invite, setInvite] = useState(null)
  const [checking, setChecking] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)

  const codeRef = useRef(null)
  const copiedTimerRef = useRef(null)

  useEffect(() => {
    let active = true

    if (!me || hasPartner) {
      setChecking(false)
      return () => {
        active = false
      }
    }

    setChecking(true)
    supabase
      .from('world_invites')
      .select('code, expires_at')
      .eq('world_id', world.id)
      .is('used_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
      .then(({ data, error: queryError }) => {
        if (!active) return
        if (!queryError && data) {
          setInvite({ code: data.code, expiresAt: data.expires_at })
        }
        setChecking(false)
      })
      .catch(() => {
        if (active) setChecking(false)
      })

    return () => {
      active = false
    }
  }, [me, hasPartner, world.id])

  useEffect(
    () => () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!copied) return undefined
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2200)
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    }
  }, [copied])

  async function generateInvite() {
    if (generating) return

    setGenerating(true)
    setError(null)
    setCopyFailed(false)
    setCopied(false)

    try {
      const { data, error: rpcError } = await supabase.rpc('create_invitation', {
        p_world_id: world.id,
      })

      if (rpcError) {
        setError(friendlyInviteError(rpcError))
        return
      }

      if (!data?.success || !data?.code || !data?.expires_at) {
        setError('邀请码没有返回有效结果，请稍后再试。')
        return
      }

      setInvite({
        code: data.code,
        expiresAt: data.expires_at,
      })
    } catch {
      setError('网络连接失败，请检查网络后重试。')
    } finally {
      setGenerating(false)
    }
  }

  async function copyInvite() {
    if (!invite?.code) return

    setCopyFailed(false)

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('clipboard unavailable')
      }
      await navigator.clipboard.writeText(invite.code)
      setCopied(true)
    } catch {
      setCopied(false)
      setCopyFailed(true)
      requestAnimationFrame(() => {
        codeRef.current?.focus()
        codeRef.current?.select()
      })
    }
  }

  if (!me || hasPartner) return null

  return (
    <PixelCard tone="butter" className="invite-card">
      <div className="invite-card__head">
        <div>
          <p className="invite-card__eyebrow">Partner</p>
          <h2 className="invite-card__title">邀请伙伴</h2>
          <p className="invite-card__lead">
            生成一个真实邀请码，发给对方后，对方就能加入「{world.name}」。
          </p>
        </div>

        <PixelButton
          variant="butter"
          size="sm"
          onClick={generateInvite}
          disabled={generating || checking}
        >
          {checking
            ? '正在检查…'
            : generating
              ? '正在生成…'
              : invite
                ? '生成新的邀请码'
                : '生成邀请码'}
        </PixelButton>
      </div>

      {error && (
        <p className="invite-card__error" role="alert">
          {error}
        </p>
      )}

      {checking ? (
        <p className="invite-card__hint" role="status">
          正在检查已有邀请码…
        </p>
      ) : invite ? (
        <div className="invite-card__result">
          <p className="invite-card__label">
            {copied ? '已复制到剪贴板' : '当前有效邀请码'}
          </p>

          <div className="invite-card__code-row">
            <input
              ref={codeRef}
              className="invite-card__code"
              value={invite.code}
              readOnly
              spellCheck={false}
              aria-label="邀请码"
              onFocus={(event) => event.target.select()}
            />
            <PixelButton variant="ghost" size="sm" onClick={copyInvite}>
              {copied ? '已复制' : '复制邀请码'}
            </PixelButton>
          </div>

          <p className="invite-card__expiry">
            有效期至：{expiresLabel(invite.expiresAt)}（7 天有效）
          </p>

          {copyFailed && (
            <p className="invite-card__copy-error" role="alert">
              浏览器没有允许自动复制。请手动选中上面的邀请码后复制。
            </p>
          )}
        </div>
      ) : (
        <p className="invite-card__hint">
          还没有有效邀请码。生成后，把 32 位邀请码发给对方即可。
        </p>
      )}

      <p className="invite-card__note">
        只有当前 World 的 active 成员可以生成邀请。每个 World 最多 10 个有效邀请，
        已存在有效邀请时也可以继续生成新的邀请码，最终以数据库返回结果为准。
      </p>
    </PixelCard>
  )
}

export default InvitePartner
