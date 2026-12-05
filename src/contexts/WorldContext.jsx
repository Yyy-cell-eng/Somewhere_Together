import { useCallback, useEffect, useMemo, useState } from 'react'
import { WorldContext } from './worldContext.js'
import { useAuth } from './useAuth.js'
import { supabase } from '../lib/supabase.js'

const STORAGE_PREFIX = 'somewhere-together:selected-world:'

function storageKeyFor(userId) {
  return `${STORAGE_PREFIX}${userId}`
}

function daysTogether(createdAt) {
  const started = new Date(createdAt).getTime()
  if (Number.isNaN(started)) return 1
  return Math.max(1, Math.floor((Date.now() - started) / 86400000) + 1)
}

/**
 * 把数据库中的 World / members 转成页面使用的展示结构。
 *
 * 只包含真实的 World 与成员基础信息；
 * plant / pet / letters / gifts / memories 等业务数据由各自页面查询。
 */
function buildDisplayWorld(worldRow, members) {
  const displayMembers = [...members]
  if (!displayMembers.some((member) => member.role === 'partner')) {
    displayMembers.push({
      id: 'pending-partner',
      membershipId: null,
      name: '等待伙伴',
      avatar: 'yiyi',
      role: 'partner',
      pending: true,
    })
  }

  displayMembers.sort((left, right) => {
    if (left.role === right.role) return 0
    return left.role === 'creator' ? -1 : 1
  })

  return {
    id: worldRow.id,
    name: worldRow.name,
    timezone: worldRow.timezone,
    createdAt: worldRow.created_at,
    daysTogether: daysTogether(worldRow.created_at),
    members: displayMembers,
  }
}

async function loadWorld(worldId) {
  const { data: worldRow, error: worldError } = await supabase
    .from('worlds')
    .select('id, name, timezone, status, created_at, created_by')
    .eq('id', worldId)
    .maybeSingle()

  if (worldError) {
    throw new Error('无法读取这个 World，请稍后重试。')
  }

  if (!worldRow || worldRow.status !== 'active') {
    throw new Error('这个 World 现在无法访问，可能已经归档或你已不再是成员。')
  }

  const { data: memberRows, error: memberError } = await supabase
    .from('world_members')
    .select('id, user_id, role, status, joined_at')
    .eq('world_id', worldId)
    .eq('status', 'active')
    .order('joined_at', { ascending: true })

  if (memberError) {
    throw new Error('无法读取 World 成员，请稍后重试。')
  }

  if (!memberRows?.length) {
    throw new Error('你还不是这个 World 的成员。')
  }

  const profileIds = [...new Set(memberRows.map((row) => row.user_id))]
  const { data: profileRows, error: profileError } = await supabase
    .from('profiles')
    .select('id, display_name, avatar_key')
    .in('id', profileIds)

  if (profileError) {
    // 成员身份已经确认，资料读取失败时使用安全的占位昵称/头像，
    // 不把 Supabase 原始错误暴露给页面。
    console.warn('无法读取 World 成员资料，将使用占位资料。')
  }

  const profiles = new Map((profileRows ?? []).map((row) => [row.id, row]))

  const members = memberRows.map((row) => {
    const profile = profiles.get(row.user_id)
    return {
      id: row.user_id,
      membershipId: row.id,
      name: profile?.display_name?.trim() || '新朋友',
      avatar: profile?.avatar_key === 'yiyi' ? 'yiyi' : 'momo',
      role: row.role,
      joinedAt: row.joined_at,
    }
  })

  return buildDisplayWorld(worldRow, members)
}

export function WorldProvider({ children }) {
  const { user, loading: authLoading } = useAuth()
  const [selectedWorldId, setSelectedWorldId] = useState(null)
  const [world, setWorld] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // 登录后恢复该用户上次进入的 World；不同用户使用不同的 localStorage key。
  useEffect(() => {
    let cancelled = false

    if (authLoading) {
      return () => {
        cancelled = true
      }
    }

    if (!user) {
      setSelectedWorldId(null)
      setWorld(null)
      setError(null)
      setLoading(false)
      return () => {
        cancelled = true
      }
    }

    const key = storageKeyFor(user.id)
    const storedId = window.localStorage.getItem(key)

    if (!storedId) {
      setSelectedWorldId(null)
      setWorld(null)
      setError(null)
      setLoading(false)
      return () => {
        cancelled = true
      }
    }

    setSelectedWorldId(storedId)
    setLoading(true)
    setError(null)

    loadWorld(storedId)
      .then((nextWorld) => {
        if (cancelled) return
        setWorld(nextWorld)
      })
      .catch((loadError) => {
        if (cancelled) return
        window.localStorage.removeItem(key)
        setSelectedWorldId(null)
        setWorld(null)
        setError(loadError.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [authLoading, user])

  const selectWorld = useCallback(
    async (worldId) => {
      if (!user) {
        throw new Error('登录状态已失效，请重新登录。')
      }

      const key = storageKeyFor(user.id)
      window.localStorage.setItem(key, worldId)
      setSelectedWorldId(worldId)
      setWorld(null)
      setError(null)
      setLoading(true)

      try {
        const nextWorld = await loadWorld(worldId)
        setWorld(nextWorld)
        return nextWorld
      } catch (loadError) {
        window.localStorage.removeItem(key)
        setSelectedWorldId(null)
        setWorld(null)
        setError(loadError.message)
        throw loadError
      } finally {
        setLoading(false)
      }
    },
    [user],
  )

  const clearWorld = useCallback(() => {
    if (user) {
      window.localStorage.removeItem(storageKeyFor(user.id))
    }
    setSelectedWorldId(null)
    setWorld(null)
    setError(null)
    setLoading(false)
  }, [user])

  const refreshWorld = useCallback(async () => {
    if (!selectedWorldId) return null

    try {
      const nextWorld = await loadWorld(selectedWorldId)
      setWorld(nextWorld)
      return nextWorld
    } catch {
      return null
    }
  }, [selectedWorldId])

  useEffect(() => {
    if (!selectedWorldId) return undefined

    const channel = supabase
      .channel(`world-context-${selectedWorldId}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'world_members',
          filter: `world_id=eq.${selectedWorldId}`,
        },
        () => refreshWorld(),
      )
      .on(
        'postgres_changes',
        {
          event: 'update',
          schema: 'public',
          table: 'worlds',
          filter: `id=eq.${selectedWorldId}`,
        },
        () => refreshWorld(),
      )
      .on(
        'postgres_changes',
        { event: 'update', schema: 'public', table: 'profiles' },
        () => refreshWorld(),
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [selectedWorldId, refreshWorld])
  const value = useMemo(
    () => ({
      selectedWorldId,
      world,
      loading: authLoading || loading,
      error,
      selectWorld,
      clearWorld,
      refreshWorld,
    }),
    [
      selectedWorldId,
      world,
      authLoading,
      loading,
      error,
      selectWorld,
      clearWorld,
      refreshWorld,
    ],
  )

  return <WorldContext.Provider value={value}>{children}</WorldContext.Provider>
}
