import { useCallback, useState } from 'react'
import { Link, NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { useProfile } from '../contexts/useProfile.js'
import PixelButton from './ui/PixelButton.jsx'
import { AvatarSprite } from './sprites/SceneSprites.jsx'
import ProfileEditor from './ProfileEditor.jsx'
import NotificationCenter from './NotificationCenter.jsx'
import './NavBar.css'

/**
 * 站点导航。
 * 桌面端显示在顶部，移动端固定在底部（见 NavBar.css 的媒体查询）。
 * 六个链接与 PRD 中的六个页面一一对应，右侧提供退出登录入口。
 */
const NAV_ITEMS = [
  { to: '/', label: 'Home', end: true },
  { to: '/garden', label: 'Garden' },
  { to: '/pet', label: 'Our Pet' },
  { to: '/letters', label: 'Letters' },
  { to: '/gifts', label: 'Gifts' },
  { to: '/memories', label: 'Memories' },
]

function NavBar() {
  const { user, signOut } = useAuth()
  const { world } = useWorld()
  const { profile } = useProfile()
  const [profileOpen, setProfileOpen] = useState(false)
  const closeProfile = useCallback(() => setProfileOpen(false), [])
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const [authError, setAuthError] = useState(null)

  async function handleSignOut() {
    if (signingOut) return
    setSigningOut(true)
    setAuthError(null)

    const { error } = await signOut()
    if (error) {
      setAuthError('退出失败，请稍后重试。')
      setSigningOut(false)
      return
    }

    navigate('/auth', { replace: true })
  }

  return (
    <>
      <header className="nav">
      <div className="nav__inner">
        <p className="nav__brand">
          <span className="nav__brand-name">Somewhere Together</span>
          {world?.name ? (
            <Link
              to="/start"
              className="nav__world"
              title="创建或加入另一个 World"
              aria-label={`当前 World：${world.name}。创建或加入另一个 World`}
            >
              {world.name}
            </Link>
          ) : (
            <span className="nav__world nav__world--empty">未选择 World</span>
          )}
        </p>

        <nav className="nav__links" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                isActive ? 'nav__link nav__link--active' : 'nav__link'
              }
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="nav__account">
          {user && <NotificationCenter />}

          <button
            type="button"
            className="nav__profile"
            onClick={() => setProfileOpen(true)}
            aria-label="编辑个人资料"
            title="编辑个人资料"
          >
            <AvatarSprite
              variant={profile?.avatar_key === 'yiyi' ? 'yiyi' : 'momo'}
              width={26}
              label="我的头像"
            />
            <span className="nav__profile-name">
              {profile?.display_name ?? '我的资料'}
            </span>
          </button>

          {user?.email && (
            <span className="nav__email" title={user.email}>
              {user.email}
            </span>
          )}

          {authError && (
            <span className="nav__auth-error" role="alert">
              {authError}
            </span>
          )}

          <PixelButton
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            disabled={signingOut}
            aria-label="退出登录"
          >
            {signingOut ? '退出中…' : '退出'}
          </PixelButton>
        </div>
      </div>
      </header>
      <ProfileEditor open={profileOpen} onClose={closeProfile} />
    </>
  )
}

export default NavBar
