import { Outlet } from 'react-router-dom'
import NavBar from './NavBar.jsx'
import './AppLayout.css'

/**
 * 页面外壳：导航只渲染一次，页面内容通过 <Outlet /> 切换。
 */
function AppLayout() {
  return (
    <div className="layout">
      <NavBar />
      <main className="layout__main">
        <Outlet />
      </main>
    </div>
  )
}

export default AppLayout
