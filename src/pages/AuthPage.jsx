import { useState } from 'react'
import './AuthPage.css'
import PixelButton from '../components/ui/PixelButton.jsx'
import PixelCard from '../components/ui/PixelCard.jsx'
import { CloudSprite, HeartSprite } from '../components/sprites/SceneSprites.jsx'
import { supabase } from '../lib/supabase.js'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** 把 Supabase 的错误码 / 英文信息转成对用户友好的中文提示 */
function friendlyError(error) {
  const code = error?.code ?? ''
  const message = error?.message ?? ''

  const codeRules = {
    email_not_confirmed: '邮箱还没有验证。请先查收验证邮件，完成验证后再登录。',
    invalid_credentials: '邮箱或密码不正确，请重试。',
    user_already_exists: '这个邮箱可能已经注册过。请查收验证邮件，或直接尝试登录。',
    email_exists: '这个邮箱可能已经注册过。请查收验证邮件，或直接尝试登录。',
    weak_password: '密码强度不足，请至少使用 6 位字符。',
    signup_disabled: '当前暂不开放注册。',
    over_email_send_rate_limit: '验证邮件发送太频繁，请稍后再试。',
    over_request_rate_limit: '操作太频繁，请稍等一会儿再试。',
    email_address_invalid: '邮箱格式不正确，请检查后重试。',
  }

  if (codeRules[code]) return codeRules[code]

  const rules = [
    [/email not confirmed/i, '邮箱还没有验证。请先查收验证邮件，完成验证后再登录。'],
    [/invalid login credentials/i, '邮箱或密码不正确，请重试。'],
    [/user already registered/i, '这个邮箱可能已经注册过。请查收验证邮件，或直接尝试登录。'],
    [/password should be at least/i, '密码至少需要 6 位字符。'],
    [/unable to validate email|invalid email/i, '邮箱格式不正确，请检查后重试。'],
    [/rate limit|too many requests/i, '操作太频繁，请稍等一会儿再试。'],
    [/network|fetch/i, '网络连接失败，请检查网络后重试。'],
  ]
  const matched = rules.find(([pattern]) => pattern.test(message))
  return matched ? matched[1] : '操作失败，请稍后再试。'
}

function AuthPage() {
  const [mode, setMode] = useState('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const isSignup = mode === 'signup'
  const isForgot = mode === 'forgot'

  function switchMode() {
    setMode(isSignup ? 'signin' : 'signup')
    setPassword('')
    setConfirmPassword('')
    setErrors({})
    setMessage(null)
  }

  function openForgotPassword() {
    setMode('forgot')
    setPassword('')
    setConfirmPassword('')
    setErrors({})
    setMessage(null)
  }

  function backToSignin() {
    setMode('signin')
    setPassword('')
    setConfirmPassword('')
    setErrors({})
    setMessage(null)
  }

  function validate() {
    const next = {}
    const trimmedEmail = email.trim()

    if (!trimmedEmail) {
      next.email = '请输入邮箱'
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      next.email = '邮箱格式不正确'
    }

    if (isForgot) return next

    if (!password) {
      next.password = '请输入密码'
    } else if (isSignup && password.length < 6) {
      next.password = '密码至少需要 6 位字符'
    }

    if (isSignup && confirmPassword !== password) {
      next.confirmPassword = '两次输入的密码不一致'
    }

    return next
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return

    const nextErrors = validate()
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    setMessage(null)

    try {
      if (isForgot) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reset-password`,
        })

        if (error) {
          setMessage({ tone: 'error', text: friendlyError(error) })
        } else {
          setMessage({
            tone: 'success',
            text: '重置邮件已发送。请查收邮箱，点击邮件中的链接设置新密码。',
          })
        }
      } else if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        })

        if (error) {
          setMessage({ tone: 'error', text: friendlyError(error) })
        } else if (data.session) {
          setMessage({ tone: 'success', text: '注册成功，正在进入你们的小世界…' })
        } else if (data.user?.identities?.length === 0) {
          setMessage({
            tone: 'info',
            text: '这个邮箱可能已经注册过。请查收验证邮件，或直接尝试登录。',
          })
        } else {
          setMessage({
            tone: 'success',
            text: '注册成功！请前往邮箱查收验证邮件，完成验证后即可登录。',
          })
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })

        if (error) {
          setMessage({ tone: 'error', text: friendlyError(error) })
        }
      }
    } catch {
      setMessage({ tone: 'error', text: '网络连接失败，请检查网络后重试。' })
    } finally {
      setSubmitting(false)
    }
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

      <PixelCard className="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title" className="auth-title">
          {isForgot ? '找回密码' : isSignup ? '开始你们的小世界' : '欢迎回来'}
        </h1>
        <p className="auth-subtitle">
          {isForgot
            ? '输入注册时使用的邮箱，我们会发送一封密码重置邮件。'
            : isSignup
              ? '注册一个账号，和对方一起照顾植物、宠物和回忆。'
              : '登录后继续照顾你们共同的小世界。'}
        </p>

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          <div className="auth-field">
            <label htmlFor="auth-email">邮箱</label>
            <input
              id="auth-email"
              type="email"
              className="auth-input"
              value={email}
              autoComplete="email"
              placeholder="you@example.com"
              disabled={submitting}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'auth-email-error' : undefined}
              onChange={(event) => {
                setEmail(event.target.value)
                if (errors.email) setErrors((current) => ({ ...current, email: undefined }))
              }}
            />
            {errors.email && (
              <p id="auth-email-error" className="auth-error" role="alert">
                {errors.email}
              </p>
            )}
          </div>

          {!isForgot && (
            <div className="auth-field">
              <div className="auth-label-row">
                <label htmlFor="auth-password">密码</label>
                {!isSignup && (
                  <button
                    type="button"
                    className="auth-forgot"
                    onClick={openForgotPassword}
                    disabled={submitting}
                  >
                    忘记密码？
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                className="auth-input"
                value={password}
                autoComplete={isSignup ? 'new-password' : 'current-password'}
                placeholder={isSignup ? '至少 6 位字符' : '请输入密码'}
                disabled={submitting}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'auth-password-error' : undefined}
                onChange={(event) => {
                  setPassword(event.target.value)
                  if (errors.password) {
                    setErrors((current) => ({ ...current, password: undefined }))
                  }
                }}
              />
              {errors.password && (
                <p id="auth-password-error" className="auth-error" role="alert">
                  {errors.password}
                </p>
              )}
            </div>
          )}

          {isSignup && (
            <div className="auth-field">
              <label htmlFor="auth-confirm">确认密码</label>
              <input
                id="auth-confirm"
                type="password"
                className="auth-input"
                value={confirmPassword}
                autoComplete="new-password"
                placeholder="再输入一次密码"
                disabled={submitting}
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={
                  errors.confirmPassword ? 'auth-confirm-error' : undefined
                }
                onChange={(event) => {
                  setConfirmPassword(event.target.value)
                  if (errors.confirmPassword) {
                    setErrors((current) => ({ ...current, confirmPassword: undefined }))
                  }
                }}
              />
              {errors.confirmPassword && (
                <p id="auth-confirm-error" className="auth-error" role="alert">
                  {errors.confirmPassword}
                </p>
              )}
            </div>
          )}

          {message && (
            <p
              className={`auth-message auth-message--${message.tone}`}
              role={message.tone === 'error' ? 'alert' : 'status'}
            >
              {message.text}
            </p>
          )}

          <PixelButton type="submit" block disabled={submitting}>
            {submitting
              ? '请稍候…'
              : isForgot
                ? '发送重置邮件'
                : isSignup
                  ? '创建账号'
                  : '登录'}
          </PixelButton>
        </form>

        {isForgot ? (
          <p className="auth-note">
            如果没有收到邮件，请检查垃圾邮件，或稍后重新发送。
          </p>
        ) : isSignup ? (
          <p className="auth-note">
            如果项目的邮箱验证已开启，注册后需要先查收邮件完成验证。
          </p>
        ) : (
          <p className="auth-note">完成邮箱验证后，回到这里登录即可。</p>
        )}

        <div className="auth-switch">
          {isForgot ? (
            <>
              <span>想起密码了？</span>
              <button
                type="button"
                className="auth-switch__button"
                onClick={backToSignin}
                disabled={submitting}
              >
                返回登录
              </button>
            </>
          ) : (
            <>
              <span>{isSignup ? '已经有账号了？' : '还没有账号？'}</span>
              <button
                type="button"
                className="auth-switch__button"
                onClick={switchMode}
                disabled={submitting}
              >
                {isSignup ? '去登录' : '创建一个'}
              </button>
            </>
          )}
        </div>
      </PixelCard>

      <p className="auth-footer">Even miles apart, we grow together.</p>
    </main>
  )
}

export default AuthPage
