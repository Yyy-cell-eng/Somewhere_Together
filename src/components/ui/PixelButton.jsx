import './PixelButton.css'

const VARIANTS = new Set(['primary', 'secondary', 'pink', 'sky', 'butter', 'ghost'])
const SIZES = new Set(['sm', 'md'])

/**
 * 像素风按钮。
 *
 * 用法：
 *   <PixelButton>浇水</PixelButton>
 *   <PixelButton variant="pink" size="sm">写信</PixelButton>
 *   <PixelButton block disabled>暂不可用</PixelButton>
 *
 * 说明：需要跳转时，把 <Link> 包在按钮外面或直接用 <NavLink> 加样式，
 * 避免让按钮承担路由职责。
 */
function PixelButton({
  children,
  variant = 'primary',
  size = 'md',
  block = false,
  className = '',
  type = 'button',
  ...rest
}) {
  const classes = [
    'pixel-button',
    `pixel-button--${VARIANTS.has(variant) ? variant : 'primary'}`,
    `pixel-button--${SIZES.has(size) ? size : 'md'}`,
    block ? 'pixel-button--block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button type={type} className={classes} {...rest}>
      {children}
    </button>
  )
}

export default PixelButton
