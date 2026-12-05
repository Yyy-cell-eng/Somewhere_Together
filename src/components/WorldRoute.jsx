import { Navigate, Outlet } from 'react-router-dom'
import { useWorld } from '../contexts/useWorld.js'

/**
 * 进入六个主页面之前，必须已经选中一个可访问的 World。
 * 没有 World 时进入创建/加入页；加载失败时也回到该页并带上错误原因。
 */
function WorldRoute() {
  const { world, loading, error } = useWorld()

  if (loading) {
    return (
      <section className="page" role="status" aria-live="polite">
        <p className="page__text">正在打开你们的小世界…</p>
      </section>
    )
  }

  if (!world) {
    return (
      <Navigate
        to="/start"
        replace
        state={error ? { worldError: error } : undefined}
      />
    )
  }

  return <Outlet />
}

export default WorldRoute
