import { useEffect } from 'react'
import { supabase } from '../lib/supabase.js'

/**
 * 订阅某一个 World 的业务表变化，并调用页面自己的刷新函数。
 * 真正的数据过滤仍由 Realtime 的 RLS + JWT 决定。
 */
export function useWorldRealtime(table, worldId, refresh, enabled = true) {
  useEffect(() => {
    if (!enabled || !worldId || !refresh) return undefined

    const channel = supabase
      .channel(`world-${table}-${worldId}-${Date.now()}-${Math.random()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table,
          filter: `world_id=eq.${worldId}`,
        },
        () => {
          refresh()
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [table, worldId, refresh, enabled])
}
