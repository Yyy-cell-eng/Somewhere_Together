/**
 * 像素精灵渲染器。
 *
 * 把「字符网格 + 调色板」渲染成内联 SVG 的像素方块：
 *   grid 的每一行是一个字符串，每个字符对应 palette 里的一个颜色；
 *   '.' 表示透明；同一精灵内每行长度必须一致。
 *
 * 用法：
 *   <PixelSprite grid={SUN.grid} palette={SUN.palette} className="scene__sun" />
 *   <PixelSprite grid={...} palette={...} label="Momo 的头像" width={64} />
 *
 * 说明：
 * - 不传 width 时，宽度为 `--pixel-unit × 列数`，由场景统一控制像素颗粒大小；
 * - 传 label 时输出 role="img" + aria-label，否则对辅助技术隐藏（装饰元素）。
 */
function PixelSprite({
  grid,
  palette,
  label,
  className = '',
  width,
  style,
}) {
  const rows = grid.length
  const cols = grid[0]?.length ?? 0

  const pixels = []
  for (let y = 0; y < rows; y += 1) {
    const row = grid[y]
    for (let x = 0; x < row.length; x += 1) {
      const color = palette[row[x]]
      if (!color) continue
      pixels.push(
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill={color} />,
      )
    }
  }

  const sizeStyle = {
    width: width ?? `calc(var(--pixel-unit, 4px) * ${cols})`,
    ...style,
  }

  return (
    <svg
      className={`pixel-sprite ${className}`.trim()}
      viewBox={`0 0 ${cols} ${rows}`}
      shapeRendering="crispEdges"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
      focusable="false"
      style={sizeStyle}
    >
      {pixels}
    </svg>
  )
}

export default PixelSprite
