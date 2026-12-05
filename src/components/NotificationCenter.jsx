import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './NotificationCenter.css'
import { HeartSprite } from './sprites/SceneSprites.jsx'
import PixelButton from './ui/PixelButton.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { supabase } from '../lib/supabase.js'

const NOTIFICATION_ERROR = '通知暂时无法读取，请稍后再试。'

function NotificationCenter() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [marking, setMarking] = useState(false)

  const load = useCallback(async () => {
    if (!user) {
      setItems([])
      setLoading(false)
      return
    }

    const { data, error: loadError } = await supabase
      .from('notifications')
      .select(
        'id, world_id, actor_id, notification_type, title, body, target_path, available_at, read_at, created_at',
      )
      .order('available_at', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(30)

    if (loadError) {
      setError(NOTIFICATION_ERROR)
      setLoading(false)
      return
    }

    setItems(data ?? [])
    setError(null)
    setLoading(false)
  }, [user])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (!user) return undefined
    const timer = setInterval(load, 60000)
    return () => clearInterval(timer)
  }, [user, load])

  useEffect(() => {
    if (!user) return undefined

    const channel = supabase
      .channel(`notifications-${user.id}-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${user.id}`,
        },
        () => load(),
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user, load])

  useEffect(() => {
    if (!open) return undefined
    function onKey(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const unreadCount = items.filter((item) => !item.read_at).length

  async function markRead(item) {
    if (!item.read_at) {
      const { data, error: rpcError } = await supabase.rpc(
        'mark_notification_read',
        { p_notification_id: item.id },
      )
      if (rpcError) {
        setError('标记通知失败，请稍后再试。')
      } else if (data?.read_at) {
        setItems((list) =>
          list.map((entry) =>
            entry.id === item.id ? { ...entry, read_at: data.read_at } : entry,
          ),
        )
      }
    }

    if (item.target_path) {
      navigate(item.target_path)
      setOpen(false)
    }
  }

  async function markAllRead() {
    if (marking) return
    setMarking(true)
    const { error: rpcError } = await supabase.rpc('mark_all_notifications_read')
    if (rpcError) {
      setError('标记通知失败，请稍后再试。')
    } else {
      setItems((list) => list.map((item) => ({ ...item, read_at: item.read_at ?? new Date().toISOString() })))
    }
    setMarking(false)
  }

  return (
    <div className="notification-center">
      <button
        type="button"
        className="notification-center__bell"
        onClick={() => setOpen((current) => !current)}
        aria-label={unreadCount > 0 ? `通知，${unreadCount} 条未读` : '通知'}
        aria-expanded={open}
      >
        <HeartSprite width={20} />
        {unreadCount > 0 && (
          <span className="notification-center__badge" aria-hidden="true">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="notification-panel" role="dialog" aria-label="通知列表">
          <div className="notification-panel__head">
            <div>
              <p className="notification-panel__eyebrow">Notifications</p>
              <h2 className="notification-panel__title">通知</h2>
            </div>
            <button
              type="button"
              className="notification-panel__close"
              onClick={() => setOpen(false)}
              aria-label="关闭通知"
            >
              ×
            </button>
          </div>

          {error && (
            <p className="notification-panel__error" role="alert">
              {error}
            </p>
          )}

          {loading ? (
            <p className="notification-panel__hint">正在读取通知…</p>
          ) : items.length === 0 ? (
            <p className="notification-panel__hint">还没有通知。</p>
          ) : (
            <>
              <ul className="notification-list">
                {items.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`notification-item${item.read_at ? '' : ' notification-item--unread'}`}
                      onClick={() => markRead(item)}
                    >
                      <span className="notification-item__title">{item.title}</span>
                      <span className="notification-item__body">{item.body}</span>
                      <span className="notification-item__meta">
                        {new Date(item.available_at).toLocaleString('zh-CN')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>

              {unreadCount > 0 && (
                <PixelButton
                  variant="ghost"
                  size="sm"
                  onClick={markAllRead}
                  disabled={marking}
                >
                  {marking ? '正在标记…' : '全部标为已读'}
                </PixelButton>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default NotificationCenter
