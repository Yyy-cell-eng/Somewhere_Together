import { useEffect, useRef, useState } from 'react'
import './ProfileEditor.css'
import PixelButton from './ui/PixelButton.jsx'
import PixelCard from './ui/PixelCard.jsx'
import { AvatarSprite } from './sprites/SceneSprites.jsx'
import { useProfile } from '../contexts/useProfile.js'
import { useWorld } from '../contexts/useWorld.js'

const AVATARS = [
  { key: 'momo', label: 'Momo' },
  { key: 'yiyi', label: 'Yiyi' },
]

function ProfileEditor({ open, onClose }) {
  const { profile, loading, error: profileError, updateProfile } = useProfile()
  const { refreshWorld } = useWorld()

  const [displayName, setDisplayName] = useState('')
  const [avatarKey, setAvatarKey] = useState('momo')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  const nameRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined

    setDisplayName(profile?.display_name ?? '')
    setAvatarKey(profile?.avatar_key ?? 'momo')
    setError(null)

    const timer = setTimeout(() => nameRef.current?.focus(), 0)
    return () => clearTimeout(timer)
  }, [open, profile?.display_name, profile?.avatar_key])

  useEffect(() => {
    if (!open) return undefined

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !saving) {
        onClose()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [open, saving, onClose])

  if (!open) return null

  async function handleSubmit(event) {
    event.preventDefault()
    if (saving) return

    const nextName = displayName.trim()
    if (nextName.length < 1 || nextName.length > 24) {
      setError('昵称需要是 1–24 个字符。')
      return
    }

    setSaving(true)
    setError(null)

    try {
      await updateProfile({
        display_name: nextName,
        avatar_key: avatarKey,
      })
      // 让 WorldContext 重新读取成员 profile，避免其他页面继续显示旧昵称/头像。
      await refreshWorld()
      onClose()
    } catch (submitError) {
      setError(submitError.message || '个人资料保存失败，请稍后再试。')
    } finally {
      setSaving(false)
    }
  }

  function handleOverlayMouseDown(event) {
    if (event.target === event.currentTarget && !saving) {
      onClose()
    }
  }

  return (
    <div className="profile-modal" onMouseDown={handleOverlayMouseDown}>
      <PixelCard
        className="profile-modal__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-modal-title"
      >
        <div className="profile-modal__head">
          <div>
            <p className="profile-modal__eyebrow">Your profile</p>
            <h2 id="profile-modal-title" className="profile-modal__title">
              编辑个人资料
            </h2>
          </div>
          <button
            type="button"
            className="profile-modal__close"
            onClick={onClose}
            disabled={saving}
            aria-label="关闭个人资料编辑"
          >
            ×
          </button>
        </div>

        {(error || profileError) && (
          <p className="profile-modal__error" role="alert">
            {error || profileError}
          </p>
        )}

        {loading && !profile ? (
          <p className="profile-modal__loading" role="status">
            正在读取个人资料…
          </p>
        ) : (
          <form className="profile-form" onSubmit={handleSubmit} noValidate>
            <div className="profile-field">
              <label htmlFor="profile-display-name">昵称</label>
              <input
                id="profile-display-name"
                ref={nameRef}
                type="text"
                value={displayName}
                maxLength={24}
                autoComplete="nickname"
                placeholder="你的昵称"
                disabled={saving}
                onChange={(event) => {
                  setDisplayName(event.target.value)
                  if (error) setError(null)
                }}
              />
              <p className="profile-field__hint">
                1–24 个字符，会显示在你们的 World 中。
              </p>
            </div>

            <fieldset className="profile-field" disabled={saving}>
              <legend>头像</legend>
              <div className="profile-avatars">
                {AVATARS.map((avatar) => (
                  <label
                    key={avatar.key}
                    className={`profile-avatar${
                      avatarKey === avatar.key ? ' profile-avatar--active' : ''
                    }`}
                  >
                    <input
                      type="radio"
                      name="profile-avatar"
                      value={avatar.key}
                      checked={avatarKey === avatar.key}
                      onChange={() => setAvatarKey(avatar.key)}
                      className="profile-avatar__input"
                    />
                    <AvatarSprite
                      variant={avatar.key}
                      width={48}
                      label={`${avatar.label} 头像`}
                    />
                    <span>{avatar.label}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="profile-form__actions">
              <PixelButton type="submit" disabled={saving}>
                {saving ? '正在保存…' : '保存资料'}
              </PixelButton>
              <PixelButton
                type="button"
                variant="ghost"
                onClick={onClose}
                disabled={saving}
              >
                取消
              </PixelButton>
            </div>
          </form>
        )}
      </PixelCard>
    </div>
  )
}

export default ProfileEditor
