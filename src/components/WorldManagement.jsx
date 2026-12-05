import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import './WorldManagement.css'
import PixelButton from './ui/PixelButton.jsx'
import PixelCard from './ui/PixelCard.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'

const MANAGEMENT_ERROR_MESSAGES = {
  not_authenticated: '登录状态已失效，请重新登录后再试。',
  profile_missing: '你的用户资料还没有准备好，请刷新页面后重试。',
  world_not_found: '找不到这个 World。',
  not_world_member: '你已经不是这个 World 的成员了。',
  creator_cannot_leave: 'Creator 不能主动离开 World，请使用归档。',
  not_world_creator: '只有 Creator 可以归档这个 World。',
  world_archived: '这个 World 已经归档。',
  leave_cleanup_failed: '离开操作没有完成，请稍后再试。',
  world_status_change_requires_controlled_rpc:
    'World 状态保护拒绝了这次归档，请确认数据库中的函数 owner 配置。',
}

function friendlyManagementError(error) {
  const raw = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase()
  const code = Object.keys(MANAGEMENT_ERROR_MESSAGES).find((item) =>
    raw.includes(item),
  )
  if (code) return MANAGEMENT_ERROR_MESSAGES[code]

  if (/network|fetch|timeout|timed out/.test(raw)) {
    return '网络连接失败，请检查网络后重试。'
  }

  return '操作没有完成，请稍后再试。'
}

function WorldManagement() {
  const { world, clearWorld } = useWorld()
  const { user } = useAuth()
  const navigate = useNavigate()
  const me = world.members.find((member) => member.id === user?.id)

  const [confirming, setConfirming] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  if (!me || (me.role !== 'creator' && me.role !== 'partner')) {
    return null
  }

  const isCreator = me.role === 'creator'
  const action = isCreator ? 'archive' : 'leave'

  function requestAction() {
    if (submitting) return
    setError(null)
    setConfirming(action)
  }

  function cancelAction() {
    if (submitting) return
    setConfirming(null)
    setError(null)
  }

  async function confirmAction() {
    if (submitting || !confirming) return

    setSubmitting(true)
    setError(null)

    try {
      const rpcName = confirming === 'archive' ? 'archive_world' : 'leave_world'
      const { data, error: rpcError } = await supabase.rpc(rpcName, {
        p_world_id: world.id,
      })

      if (rpcError) {
        setError(friendlyManagementError(rpcError))
        return
      }

      if (!data?.success) {
        setError('操作没有返回有效结果，请稍后再试。')
        return
      }

      // 只清理当前用户当前选中的 World；其他 World 的成员关系不动。
      clearWorld()
      navigate('/start', { replace: true })
    } catch {
      setError('网络连接失败，请检查网络后重试。')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <PixelCard tone="paper" className="world-manage">
      <div className="world-manage__head">
        <div>
          <p className="world-manage__eyebrow">World settings</p>
          <h2 className="world-manage__title">管理「{world.name}」</h2>
          <p className="world-manage__role">
            你的身份：{isCreator ? 'Creator' : 'Partner'}
          </p>
        </div>

        {!confirming && (
          <PixelButton
            variant={isCreator ? 'ghost' : 'pink'}
            size="sm"
            onClick={requestAction}
            className={isCreator ? 'world-manage__archive-button' : ''}
          >
            {isCreator ? '归档 World' : '离开 World'}
          </PixelButton>
        )}
      </div>

      {error && (
        <p className="world-manage__error" role="alert">
          {error}
        </p>
      )}

      {confirming && (
        <div className="world-manage__confirm" role="alert">
          {confirming === 'archive' ? (
            <>
              <p className="world-manage__confirm-title">确定归档这个 World 吗？</p>
              <p className="world-manage__confirm-text">
                归档后「{world.name}」将停止正常使用，当前成员将无法继续进行该 World
                的业务操作。未使用的邀请码会被撤销。此操作只影响当前 World，
                不会影响你参与的其他 World。
              </p>
            </>
          ) : (
            <>
              <p className="world-manage__confirm-title">确定离开这个 World 吗？</p>
              <p className="world-manage__confirm-text">
                离开后你将不再是「{world.name}」的成员，将无法继续访问该 World
                的共享内容。World 本身不会被删除或归档，Creator 仍可以继续使用
                并邀请新的 Partner。
              </p>
            </>
          )}

          <div className="world-manage__confirm-actions">
            <PixelButton
              variant="pink"
              size="sm"
              onClick={confirmAction}
              disabled={submitting}
            >
              {submitting
                ? confirming === 'archive'
                  ? '正在归档…'
                  : '正在离开…'
                : confirming === 'archive'
                  ? '确认归档'
                  : '确认离开'}
            </PixelButton>
            <PixelButton
              variant="ghost"
              size="sm"
              onClick={cancelAction}
              disabled={submitting}
            >
              取消
            </PixelButton>
          </div>
        </div>
      )}

      <p className="world-manage__note">
        {isCreator
          ? 'Creator 不能直接离开 World；归档后该 World 会停止正常使用。'
          : '离开只会移除你在当前 World 的成员关系，不会删除 World 或其他 World 的数据。'}
      </p>
    </PixelCard>
  )
}

export default WorldManagement
