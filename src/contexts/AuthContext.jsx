import { useCallback, useEffect, useMemo, useState } from 'react'
import { AuthContext } from './authContext.js'
import { supabase } from '../lib/supabase.js'

/**
 * 全站唯一的认证状态来源。
 * - 首次挂载用 getSession() 恢复会话
 * - 之后用 onAuthStateChange 监听登录/退出/刷新
 * - 只创建一个监听器，组件卸载时清理
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setSession(null)
          setUser(null)
        } else {
          setSession(data.session ?? null)
          setUser(data.session?.user ?? null)
        }
        setLoading(false)
      })
      .catch(() => {
        if (!active) return
        setSession(null)
        setUser(null)
        setLoading(false)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession ?? null)
      setUser(nextSession?.user ?? null)
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut()
    return { error }
  }, [])

  const value = useMemo(
    () => ({ session, user, loading, signOut }),
    [session, user, loading, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
