import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './AuthPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import { CloudSprite, HeartSprite } from '../components/sprites/SceneSprites.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { supabase } from '../lib/supabase.js'

function friendlyResetError(error) {
  const code = error?.code ?? ''
  const message = error?.message ?? ''

  if (code === 'weak_password' || /password should be at least/i.test(message)) {
    return '密码至少需要 6 位字符。'
  }

  if (code === 'same_password' || /different from the old password/i.test(message)) {
    return '新密码不能和旧密码相同。'
  }

  if (code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit') {
    return '操作太频繁，请稍后再试。'
  }

  if (/session|expired|invalid.*token|token.*invalid/i.test(message)) {
    return '重置链接已失效，请重新发送密码重置邮件。'
  }

  if (/network|fetch|timeout|timed out/i.test(message)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '密码重置失败，请稍后再试。'
}

function ResetPasswordPage() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return

    const nextErrors = {}
    if (!password) {
      nextErrors.password = '请输入新密码'
    } else if (password.length < 6) {
      nextErrors.password = '密码至少需要 6 位字符'
    }
    if (confirmPassword !== password) {
      nextErrors.confirmPassword = '两次输入的密码不一致'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setMessage(null)

    try {
      const { error } = await supabase.auth.updateUser({ password })
      if (error) {
        setMessage({ tone: 'error', text: friendlyResetError(error) })
        return
      }

      setSuccess(true)
      await supabase.auth.signOut()
    } catch {
      setMessage({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <main className="auth-page">
        <CloudSprite className="auth-decor auth-decor--cloud" />
        <HeartSprite className="auth-decor auth-decor--heart" />
        <div className="auth-brand">
          <span className="auth-brand__mark" aria-hidden="true" />
          <p className="auth-brand__name">Somewhere Together</p>
        </div>
        <PixelCard className="auth-card">
          <p className="auth-subtitle" role="status">
            正在验证重置链接…
          </p>
        </PixelCard>
        <p className="auth-footer">Even miles apart, we grow together.</p>
      </main>
    )
  }

  if (!session && !success) {
    return (
      <main className="auth-page">
        <CloudSprite className="auth-decor auth-decor--cloud" />
        <HeartSprite className="auth-decor auth-decor--heart" />
        <div className="auth-brand">
          <span className="auth-brand__mark" aria-hidden="true" />
          <p className="auth-brand__name">Somewhere Together</p>
        </div>
        <PixelCard className="auth-card">
          <h1 className="auth-title">重置链接不可用</h1>
          <p className="auth-subtitle">
            这个密码重置链接可能已经过期或已被使用。请回到登录页重新发送重置邮件。
          </p>
          <PixelButton block onClick={() => navigate('/auth', { replace: true })}>
            返回登录
          </PixelButton>
        </PixelCard>
        <p className="auth-footer">Even miles apart, we grow together.</p>
      </main>
    )
  }

  if (success) {
    return (
      <main className="auth-page">
        <CloudSprite className="auth-decor auth-decor--cloud" />
        <HeartSprite className="auth-decor auth-decor--heart" />
        <div className="auth-brand">
          <span className="auth-brand__mark" aria-hidden="true" />
          <p className="auth-brand__name">Somewhere Together</p>
        </div>
        <PixelCard className="auth-card">
          <h1 className="auth-title">密码已更新</h1>
          <p className="auth-subtitle">
            请使用新密码重新登录，继续照顾你们的小世界。
          </p>
          <PixelButton block onClick={() => navigate('/auth', { replace: true })}>
            去登录
          </PixelButton>
        </PixelCard>
        <p className="auth-footer">Even miles apart, we grow together.</p>
      </main>
    )
  }

  return (
    <main className="auth-page">
      <CloudSprite className="auth-decor auth-decor--cloud" />
      <HeartSprite className="auth-decor auth-decor--heart" />
      <HeartSprite className="auth-decor auth-decor--heart-two" />

      <div className="auth-brand">
        <span className="auth-brand__mark" aria-hidden="true" />
        <p className="auth-brand__name">Somewhere Together</p>
      </div>

      <PixelCard className="auth-card" aria-labelledby="reset-title">
        <h1 id="reset-title" className="auth-title">
          设置新密码
        </h1>
        <p className="auth-subtitle">
          为你的账号设置一个新密码。设置成功后需要重新登录。
        </p>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-field">
            <label htmlFor="reset-password">新密码</label>
            <input
              id="reset-password"
              type="password"
              className="auth-input"
              value={password}
              autoComplete="new-password"
              placeholder="至少 6 位字符"
              disabled={submitting}
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'reset-password-error' : undefined}
              onChange={(event) => {
                setPassword(event.target.value)
                if (errors.password) {
                  setErrors((current) => ({ ...current, password: undefined }))
                }
              }}
            />
            {errors.password && (
              <p id="reset-password-error" className="auth-error" role="alert">
                {errors.password}
              </p>
            )}
          </div>

          <div className="auth-field">
            <label htmlFor="reset-confirm">确认新密码</label>
            <input
              id="reset-confirm"
              type="password"
              className="auth-input"
              value={confirmPassword}
              autoComplete="new-password"
              placeholder="再输入一次新密码"
              disabled={submitting}
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? 'reset-confirm-error' : undefined
              }
              onChange={(event) => {
                setConfirmPassword(event.target.value)
                if (errors.confirmPassword) {
                  setErrors((current) => ({
                    ...current,
                    confirmPassword: undefined,
                  }))
                }
              }}
            />
            {errors.confirmPassword && (
              <p id="reset-confirm-error" className="auth-error" role="alert">
                {errors.confirmPassword}
              </p>
            )}
          </div>

          {message && (
            <p
              className={`auth-message auth-message--${message.tone}`}
              role={message.tone === 'error' ? 'alert' : 'status'}
            >
              {message.text}
            </p>
          )}

          <PixelButton type="submit" block disabled={submitting}>
            {submitting ? '正在更新…' : '更新密码'}
          </PixelButton>
        </form>

        <div className="auth-switch">
          <span>想起密码了？</span>
          <button
            type="button"
            className="auth-switch__button"
            onClick={() => navigate('/auth', { replace: true })}
            disabled={submitting}
          >
            返回登录
          </button>
        </div>
      </PixelCard>

      <p className="auth-footer">Even miles apart, we grow together.</p>
    </main>
  )
}

export default ResetPasswordPage
