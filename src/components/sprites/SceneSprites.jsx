import PixelSprite from './PixelSprite.jsx'
import {
  SUN,
  CLOUD,
  CLOUD_SMALL,
  PLANT_SEED,
  PLANT_SPROUT,
  PLANT_SMALL,
  PLANT_GROWING,
  PLANT_BLOOM,
  PET,
  PET_HAPPY,
  BALL,
  ENVELOPE,
  GIFT_BOX,
  GIFT_BOX_PINK,
  GIFT_BOX_SKY,
  HOUSE,
  TREE,
  AVATAR_MOMO,
  AVATAR_YIYI,
  HEART,
  STAR,
} from './spriteData.js'

const PLANT_STAGES = {
  seed: PLANT_SEED,
  sprout: PLANT_SPROUT,
  small: PLANT_SMALL,
  growing: PLANT_GROWING,
  bloom: PLANT_BLOOM,
}

/**
 * 场景精灵薄封装。
 * 每个组件只负责挑选网格与调色板，动画和定位交给外层的 className。
 */

export function SunSprite(props) {
  return <PixelSprite grid={SUN.grid} palette={SUN.palette} {...props} />
}

export function CloudSprite({ small = false, ...rest }) {
  const sprite = small ? CLOUD_SMALL : CLOUD
  return <PixelSprite grid={sprite.grid} palette={sprite.palette} {...rest} />
}

/** 植物：stage 支持 seed / sprout / small / growing / bloom */
export function PlantSprite({ stage = 'bloom', ...rest }) {
  const sprite = PLANT_STAGES[stage] ?? PLANT_BLOOM
  return <PixelSprite grid={sprite.grid} palette={sprite.palette} {...rest} />
}

const PET_MOODS = {
  idle: PET,
  happy: PET_HAPPY,
}

/** 宠物：mood 支持 idle / happy */
export function PetSprite({ mood = 'idle', ...rest }) {
  const sprite = PET_MOODS[mood] ?? PET
  return <PixelSprite grid={sprite.grid} palette={sprite.palette} {...rest} />
}

export function EnvelopeSprite(props) {
  return <PixelSprite grid={ENVELOPE.grid} palette={ENVELOPE.palette} {...props} />
}

const GIFT_BOXES = {
  butter: GIFT_BOX,
  pink: GIFT_BOX_PINK,
  sky: GIFT_BOX_SKY,
}

/** 礼物盒：variant 支持 butter / pink / sky */
export function GiftBoxSprite({ variant = 'butter', ...rest }) {
  const sprite = GIFT_BOXES[variant] ?? GIFT_BOX
  return <PixelSprite grid={sprite.grid} palette={sprite.palette} {...rest} />
}

/** 小屋：纯装饰，不参与交互 */
export function HouseSprite(props) {
  return <PixelSprite grid={HOUSE.grid} palette={HOUSE.palette} {...props} />
}

/** 树：纯装饰，不参与交互 */
export function TreeSprite(props) {
  return <PixelSprite grid={TREE.grid} palette={TREE.palette} {...props} />
}

/** 头像：variant 为 momo / yiyi */
export function AvatarSprite({ variant = 'momo', ...rest }) {
  const sprite = variant === 'yiyi' ? AVATAR_YIYI : AVATAR_MOMO
  return <PixelSprite grid={sprite.grid} palette={sprite.palette} {...rest} />
}

/** 爱心：天数徽章与活动图标 */
export function HeartSprite(props) {
  return <PixelSprite grid={HEART.grid} palette={HEART.palette} {...props} />
}

/** 小球：玩耍动画 */
export function BallSprite(props) {
  return <PixelSprite grid={BALL.grid} palette={BALL.palette} {...props} />
}

/** 星星：贴纸与装饰 */
export function StarSprite(props) {
  return <PixelSprite grid={STAR.grid} palette={STAR.palette} {...props} />
}
