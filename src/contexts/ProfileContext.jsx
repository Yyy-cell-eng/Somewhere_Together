import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ProfileContext } from './profileContext.js'
import { useAuth } from './useAuth.js'
import { supabase } from '../lib/supabase.js'

const PROFILE_FIELDS = 'id, display_name, avatar_key, updated_at'
const AVATAR_KEYS = new Set(['momo', 'yiyi'])

function friendlyProfileError(error) {
  const code = error?.code ?? ''
  const message = error?.message ?? ''

  if (code === '23514') {
    return '昵称需要是 1–24 个字符。'
  }

  if (code === '42501' || /permission denied/i.test(message)) {
    return '没有权限修改这份个人资料。'
  }

  if (/network|fetch|timeout|timed out/i.test(message)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '个人资料保存失败，请稍后再试。'
}

export function ProfileProvider({ children }) {
  const { user, loading: authLoading } = useAuth()
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const requestIdRef = useRef(0)

  const loadProfile = useCallback(async (userId) => {
    if (!userId) {
      requestIdRef.current += 1
      setProfile(null)
      setError(null)
      setLoading(false)
      return null
    }

    const requestId = requestIdRef.current + 1
    requestIdRef.current = requestId
    setLoading(true)
    setError(null)

    const { data, error: loadError } = await supabase
      .from('profiles')
      .select(PROFILE_FIELDS)
      .eq('id', userId)
      .maybeSingle()

    if (requestId !== requestIdRef.current) return null

    if (loadError) {
      setProfile(null)
      setError('读取个人资料失败，请刷新页面后重试。')
      setLoading(false)
      return null
    }

    if (!data) {
      setProfile(null)
      setError('个人资料还没有准备好，请刷新页面后重试。')
      setLoading(false)
      return null
    }

    setProfile(data)
    setLoading(false)
    return data
  }, [])

  useEffect(() => {
    if (authLoading) {
      setLoading(true)
      return
    }

    if (!user) {
      requestIdRef.current += 1
      setProfile(null)
      setError(null)
      setLoading(false)
      return
    }

    loadProfile(user.id)
  }, [authLoading, user, loadProfile])

  const refreshProfile = useCallback(async () => {
    if (!user) return null
    return loadProfile(user.id)
  }, [user, loadProfile])

  const updateProfile = useCallback(
    async ({ display_name, avatar_key }) => {
      if (!user) {
        throw new Error('登录状态已失效，请重新登录。')
      }

      const nextName = String(display_name ?? '').trim()
      const nextAvatar = String(avatar_key ?? '').trim()

      if (nextName.length < 1 || nextName.length > 24) {
        throw new Error('昵称需要是 1–24 个字符。')
      }

      if (!AVATAR_KEYS.has(nextAvatar)) {
        throw new Error('请选择有效的头像。')
      }

      const { data, error: updateError } = await supabase
        .from('profiles')
        .update({
          display_name: nextName,
          avatar_key: nextAvatar,
        })
        .eq('id', user.id)
        .select(PROFILE_FIELDS)
        .maybeSingle()

      if (updateError) {
        throw new Error(friendlyProfileError(updateError))
      }

      if (!data) {
        throw new Error('个人资料更新没有返回结果，请刷新页面后重试。')
      }

      setProfile(data)
      setError(null)
      return data
    },
    [user],
  )

  const value = useMemo(
    () => ({
      profile,
      loading: authLoading || loading,
      error,
      refreshProfile,
      updateProfile,
    }),
    [profile, authLoading, loading, error, refreshProfile, updateProfile],
  )

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>
}
