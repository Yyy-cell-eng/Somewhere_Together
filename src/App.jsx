import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext.jsx'
import { ProfileProvider } from './contexts/ProfileContext.jsx'
import { WorldProvider } from './contexts/WorldContext.jsx'
import { useAuth } from './contexts/useAuth.js'
import ProtectedRoute, { SessionLoading } from './components/ProtectedRoute.jsx'
import WorldRoute from './components/WorldRoute.jsx'
import AppLayout from './components/AppLayout.jsx'
import AuthPage from './pages/AuthPage.jsx'
import ResetPasswordPage from './pages/ResetPasswordPage.jsx'
import OnboardingPage from './pages/OnboardingPage.jsx'
import HomePage from './pages/HomePage.jsx'
import GardenPage from './pages/GardenPage.jsx'
import PetPage from './pages/PetPage.jsx'
import LettersPage from './pages/LettersPage.jsx'
import GiftsPage from './pages/GiftsPage.jsx'
import MemoriesPage from './pages/MemoriesPage.jsx'

/** 已登录访问 /auth 时回到首页；会话恢复期间先显示加载状态 */
function AuthRoute() {
  const { session, loading } = useAuth()
  if (loading) return <SessionLoading />
  if (session) return <Navigate to="/" replace />
  return <AuthPage />
}

/**
 * 路由表。
 * /auth 对外；/start 用于创建或加入 World；
 * 六个主页面只有在已选中可访问 World 后才渲染。
 */
function App() {
  return (
    <AuthProvider>
      <ProfileProvider>
        <WorldProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/auth" element={<AuthRoute />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            <Route element={<ProtectedRoute />}>
              <Route path="start" element={<OnboardingPage />} />

              <Route element={<WorldRoute />}>
                <Route element={<AppLayout />}>
                  <Route index element={<HomePage />} />
                  <Route path="garden" element={<GardenPage />} />
                  <Route path="pet" element={<PetPage />} />
                  <Route path="letters" element={<LettersPage />} />
                  <Route path="gifts" element={<GiftsPage />} />
                  <Route path="memories" element={<MemoriesPage />} />
                  {/* 未知路径统一回到首页，暂时不单独做 404 页面 */}
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </Route>
            </Route>
          </Routes>
        </BrowserRouter>
        </WorldProvider>
      </ProfileProvider>
    </AuthProvider>
  )
}

export default App
