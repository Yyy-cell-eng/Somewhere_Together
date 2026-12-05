import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import './pages.css'
import './HomePage.css'
import PixelCard from '../components/ui/PixelCard.jsx'
import {
  SunSprite,
  CloudSprite,
  HouseSprite,
  TreeSprite,
  PlantSprite,
  PetSprite,
  EnvelopeSprite,
  GiftBoxSprite,
  AvatarSprite,
  HeartSprite,
} from '../components/sprites/SceneSprites.jsx'
import InvitePartner from '../components/InvitePartner.jsx'
import WorldManagement from '../components/WorldManagement.jsx'
import { useAuth } from '../contexts/useAuth.js'
import { useWorldRealtime } from '../hooks/useWorldRealtime.js'
import { useWorld } from '../contexts/useWorld.js'
import { supabase } from '../lib/supabase.js'

/* ---------- 小型展示辅助函数 ---------- */

function formatDate(iso) {
  const date = new Date(iso)
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日`
}

function giftStatus(iso) {
  const days = Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000))
  if (days === 0) return '今天就可以打开啦'
  if (days === 1) return '还有 1 天可以打开'
  return `还有 ${days} 天可以打开`
}

function previewOf(content) {
  const text = String(content ?? '').replace(/\s+/g, ' ').trim()
  return text.length > 44 ? `${text.slice(0, 44)}…` : text
}

function nameOf(world, id) {
  return world.members.find((member) => member.id === id)?.name ?? '有人'
}

function formatRelative(iso) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days} 天前`
  return formatDate(iso)
}

function ActivityIcon({ type }) {
  if (type === 'plant_seed' || type === 'water' || type === 'fertilize') {
    return <PlantSprite width={20} />
  }
  if (type === 'adopt_pet' || type === 'feed' || type === 'play' || type === 'pet') {
    return <PetSprite width={20} />
  }
  if (type === 'letter') return <EnvelopeSprite width={20} />
  if (type === 'gift' || type === 'gift_open') return <GiftBoxSprite width={20} />
  return <HeartSprite width={20} />
}
/* ---------------------------- 页面 ---------------------------- */

function HomePage() {
  const { world } = useWorld()
  const { user } = useAuth()
  const me = world.members.find((member) => member.id === user?.id) ?? world.members[0]
  const [momo, yiyi] = world.members

  const [plant, setPlant] = useState(null)
  const [pet, setPet] = useState(null)
  const [latestLetter, setLatestLetter] = useState(null)
  const [pendingGift, setPendingGift] = useState(null)
  const [recentActivities, setRecentActivities] = useState([])
  const [refreshTick, setRefreshTick] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    let active = true

    if (!me?.id) {
      setLoading(false)
      return () => {
        active = false
      }
    }

    async function loadHome() {
      setLoading(true)
      setError(null)
      setPlant(null)
      setPet(null)
      setLatestLetter(null)
      setPendingGift(null)
      setRecentActivities([])

      const [plantResult, petResult, letterResult, giftResult, activityResult] = await Promise.all([
        supabase
          .from('plants')
          .select('nickname, stage, care_points')
          .eq('world_id', world.id)
          .maybeSingle(),
        supabase
          .from('pets')
          .select('name, stage, happiness, energy, hunger')
          .eq('world_id', world.id)
          .maybeSingle(),
        supabase
          .from('letters')
          .select('title, content, sender_id, created_at')
          .eq('world_id', world.id)
          .eq('recipient_id', me.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('gifts')
          .select('title, sender_id, box_key, opens_at')
          .eq('world_id', world.id)
          .eq('recipient_id', me.id)
          .is('opened_at', null)
          .order('opens_at', { ascending: true })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('activities')
          .select('id, actor_id, activity_type, title, available_at, created_at')
          .eq('world_id', world.id)
          .lte('available_at', new Date().toISOString())
          .order('available_at', { ascending: false })
          .limit(4),
      ])

      if (!active) return

      if (
        plantResult.error ||
        petResult.error ||
        letterResult.error ||
        giftResult.error ||
        activityResult.error
      ) {
        setError('首页数据暂时无法同步，请刷新页面后重试。')
      } else {
        setPlant(plantResult.data ?? null)
        setPet(petResult.data ?? null)
        setLatestLetter(letterResult.data ?? null)
        setPendingGift(giftResult.data ?? null)
        setRecentActivities(activityResult.data ?? [])
      }

      setLoading(false)
    }

    loadHome()

    return () => {
      active = false
    }
  }, [world.id, me?.id, refreshTick])

  const requestRefresh = useCallback(() => {
    setRefreshTick((tick) => tick + 1)
  }, [])

  useWorldRealtime('activities', world.id, requestRefresh)
  useWorldRealtime('plants', world.id, requestRefresh)
  useWorldRealtime('pets', world.id, requestRefresh)
  useWorldRealtime('letters', world.id, requestRefresh)
  useWorldRealtime('gifts', world.id, requestRefresh)
  const hasAnyCard =
    Boolean(latestLetter) ||
    Boolean(pendingGift) ||
    Boolean(plant) ||
    Boolean(pet) ||
    recentActivities.length > 0

  return (
    <section className="page page--wide">
      <p className="page__eyebrow">Home</p>
      <h1 className="page__title">Our Little World</h1>

      {/* 问候区 */}
      <div className="home-greeting">
        <div className="home-greeting__people">
          <div className="home-greeting__avatars">
            <AvatarSprite
              variant="momo"
              label={`${momo.name} 的头像`}
              width={48}
              className="home-greeting__avatar"
            />
            <AvatarSprite
              variant="yiyi"
              label={`${yiyi.name} 的头像`}
              width={48}
              className="home-greeting__avatar home-greeting__avatar--yiyi"
            />
          </div>

          <div className="home-greeting__text">
            <h2 className="home-greeting__names">
              {momo.name} &amp; {yiyi.name}
            </h2>
            <p className="home-greeting__line">
              {world.name} · 今天也一起照顾这个小世界吧。
            </p>
          </div>
        </div>

        <p
          className="home-greeting__days"
          aria-label={`已经一起度过 ${world.daysTogether} 天`}
        >
          <HeartSprite className="home-greeting__heart" width={16} />
          <span className="home-greeting__num">{world.daysTogether}</span>
          <span className="home-greeting__unit">days together</span>
        </p>
      </div>

      <InvitePartner />

      {(loading || error) && (
        <p
          className={`home-data-status${error ? ' home-data-status--error' : ''}`}
          role={error ? 'alert' : 'status'}
        >
          {error ?? '正在同步你们的小世界…'}
        </p>
      )}

      {/* 场景 */}
      <div className="scene" role="group" aria-label="你们共同的小世界">
        <div className="scene__sky" aria-hidden="true" />

        <SunSprite className="scene__sun" />
        <CloudSprite className="scene__cloud scene__cloud--a" />
        <CloudSprite small className="scene__cloud scene__cloud--b" />
        <CloudSprite small className="scene__cloud scene__cloud--c" />

        <div className="scene__hills" aria-hidden="true" />
        <div className="scene__ground" aria-hidden="true" />

        <div className="scene__prop scene__prop--house">
          <HouseSprite />
        </div>
        <div className="scene__prop scene__prop--tree">
          <TreeSprite />
        </div>

        <Link to="/garden" className="hotspot hotspot--garden" aria-label="去花园">
          {plant && <PlantSprite stage={plant.stage} className="hotspot__sprite" />}
          <span className="hotspot__label">Garden</span>
        </Link>

        <Link to="/pet" className="hotspot hotspot--pet" aria-label="去照顾宠物">
          {pet && (
            <PetSprite
              mood={pet.happiness >= 70 ? 'happy' : 'idle'}
              className="hotspot__sprite"
            />
          )}
          <span className="hotspot__label">Our Pet</span>
        </Link>

        <Link to="/letters" className="hotspot hotspot--letters" aria-label="去信箱">
          <EnvelopeSprite className="hotspot__sprite" />
          <span className="hotspot__label">Letters</span>
        </Link>

        <Link to="/gifts" className="hotspot hotspot--gifts" aria-label="去礼物页">
          <GiftBoxSprite className="hotspot__sprite" />
          <span className="hotspot__label">Gifts</span>
        </Link>

        <div className="scene__grass" aria-hidden="true" />
      </div>

      {/* 底部信息卡 */}
      <div className="home-cards">
        {latestLetter && (
          <PixelCard
            as={Link}
            to="/letters"
            tone="pink"
            className="home-card"
            aria-label={`查看最新信件：${latestLetter.title}`}
          >
            <p className="home-card__eyebrow">Latest letter</p>
            <h2 className="home-card__title">{latestLetter.title}</h2>
            <p className="home-card__meta">
              {nameOf(world, latestLetter.sender_id)} ·{' '}
              {formatDate(latestLetter.created_at)}
            </p>
            <p className="home-card__text">{previewOf(latestLetter.content)}</p>
            <span className="home-card__link">打开信箱 →</span>
          </PixelCard>
        )}

        {pendingGift && (
          <PixelCard
            as={Link}
            to="/gifts"
            tone="butter"
            className="home-card"
            aria-label={`查看礼物：${pendingGift.title}`}
          >
            <p className="home-card__eyebrow">Unopened gift</p>
            <div className="home-card__gift">
              <GiftBoxSprite variant={pendingGift.box_key} width={44} />
              <div>
                <h2 className="home-card__title">{pendingGift.title}</h2>
                <p className="home-card__meta">
                  来自 {nameOf(world, pendingGift.sender_id)}
                </p>
              </div>
            </div>
            <p className="home-card__status">{giftStatus(pendingGift.opens_at)}</p>
            <span className="home-card__link">去看看 →</span>
          </PixelCard>
        )}

        {recentActivities.length > 0 && (
          <PixelCard tone="sky" className="home-card home-card--activity">
            <p className="home-card__eyebrow">Recent activities</p>
            <ul className="activity-list">
              {recentActivities.map((activity) => (
                <li key={activity.id} className="activity">
                  <span className="activity__icon">
                    <ActivityIcon type={activity.activity_type} />
                  </span>
                  <span className="activity__text">
                    {nameOf(world, activity.actor_id)} {activity.title}
                  </span>
                  <time className="activity__time" dateTime={activity.available_at}>
                    {formatRelative(activity.available_at)}
                  </time>
                </li>
              ))}
            </ul>
          </PixelCard>
        )}
        {!loading && !error && !hasAnyCard && (
          <PixelCard tone="cream" className="home-card home-card--empty">
            <p className="home-card__eyebrow">A quiet little world</p>
            <h2 className="home-card__title">这里还很安静</h2>
            <p className="home-card__text">
              记录一段回忆，或者去花园、宠物、信箱和礼物页开始你们的第一件事。
            </p>
            <Link to="/memories" className="home-card__link">
              去记录回忆 →
            </Link>
          </PixelCard>
        )}
      </div>

      <WorldManagement />
    </section>
  )
}

export default HomePage
