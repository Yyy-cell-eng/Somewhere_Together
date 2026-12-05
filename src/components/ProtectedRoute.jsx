import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../contexts/useAuth.js'

/** 会话恢复期间的全屏提示，避免闪现登录页 */
export function SessionLoading() {
  return (
    <section className="page" role="status" aria-live="polite">
      <p className="page__text">正在恢复登录状态…</p>
    </section>
  )
}

/**
 * 内部页面守卫：未登录跳转 /auth，已登录放行子路由。
 * 认证判断只在这里做，六个页面本身不需要关心登录状态。
 */
function ProtectedRoute() {
  const { session, loading } = useAuth()
  const location = useLocation()

  if (loading) return <SessionLoading />
  if (!session) {
    return <Navigate to="/auth" replace state={{ from: location.pathname }} />
  }
  return <Outlet />
}

export default ProtectedRoute
