import './PixelCard.css'

const TONES = new Set(['paper', 'cream', 'pink', 'sky', 'butter'])

/**
 * 像素风卡片容器。
 *
 * 用法：
 *   <PixelCard>内容</PixelCard>
 *   <PixelCard tone="pink" className="letter-card">...</PixelCard>
 *   <PixelCard as="article" aria-label="最近的信">...</PixelCard>
 *
 * 卡片只负责视觉容器，标题与内容由调用方组织，保持组件简单。
 */
function PixelCard({
  children,
  tone = 'paper',
  className = '',
  as: Tag = 'section',
  ...rest
}) {
  const classes = [
    'pixel-card',
    `pixel-card--${TONES.has(tone) ? tone : 'paper'}`,
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <Tag className={classes} {...rest}>
      {children}
    </Tag>
  )
}

export default PixelCard
