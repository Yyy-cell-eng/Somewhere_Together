/**
 * 精灵网格与调色板（纯数据）。
 * 颜色全部引用 3.1 的设计令牌，改主题时精灵会自动跟随。
 *
 * 字符约定：
 *   '.'  透明
 *   其它 对应 palette 中的键
 */

const C = {
  ink: 'var(--color-ink)',
  sage: 'var(--color-sage)',
  sageDark: 'var(--color-sage-dark)',
  sageSoft: 'var(--color-sage-soft)',
  paper: 'var(--color-paper)',
  cream: 'var(--color-cream)',
  pink: 'var(--color-pink)',
  pinkDeep: 'var(--color-pink-deep)',
  butter: 'var(--color-butter)',
  butterDeep: 'var(--color-butter-deep)',
  sky: 'var(--color-sky)',
  skyDeep: 'var(--color-sky-deep)',
}

/* 太阳：9×9，中心暖黄，四周短光芒 */
export const SUN = {
  palette: { y: C.butter, o: C.butterDeep },
  grid: [
    '....y....',
    '....y....',
    '..yyyyy..',
    '..yoooy..',
    'yyyoooyyy',
    '..yoooy..',
    '..yyyyy..',
    '....y....',
    '....y....',
  ],
}

/* 云：14×6，天蓝描边 + 奶油白填充，浅色背景上也能看清 */
export const CLOUD = {
  palette: { o: C.skyDeep, w: C.paper },
  grid: [
    '.....oooo.....',
    '...oowwwwoo...',
    '..owwwwwwwwo..',
    '.owwwwwwwwwwo.',
    '.owwwwwwwwwwo.',
    '..oooooooooo..',
  ],
}

/* 小云：10×5，用于远处天空 */
export const CLOUD_SMALL = {
  palette: { o: C.skyDeep, w: C.paper },
  grid: [
    '...oooo...',
    '.oowwwwoo.',
    'owwwwwwwwo',
    'owwwwwwwwo',
    '.oooooooo.',
  ],
}

/* 开花的植物：16×16，花盆 + 茎叶 + 五瓣花 */
export const PLANT_BLOOM = {
  palette: {
    p: C.pink,
    b: C.butter,
    s: C.sage,
    t: C.pinkDeep,
  },
  grid: [
    '................',
    '......pppp......',
    '.....pppppp.....',
    '...pp.pbbp.pp...',
    '..ppp.pbbp.ppp..',
    '..ppp..pp..ppp..',
    '...pp..pp..pp...',
    '......pppp......',
    '.......ss.......',
    '.......ss.......',
    '....ss.ss.ss....',
    '.......ss.......',
    '....tttttttt....',
    '.....tttttt.....',
    '.....tttttt.....',
    '......tttt......',
  ],
}

/* 幼苗：16×16，两片小叶 + 短茎 */
export const PLANT_SPROUT = {
  palette: {
    s: C.sage,
    t: C.pinkDeep,
  },
  grid: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '....ss.ss.ss....',
    '.......ss.......',
    '.......ss.......',
    '.......ss.......',
    '.......ss.......',
    '....tttttttt....',
    '.....tttttt.....',
    '.....tttttt.....',
    '......tttt......',
  ],
}

/* 小猫：16×16，坐姿正脸，短耳、眼睛、鼻子与两只前爪 */
export const PET = {
  palette: { k: C.ink, w: C.paper },
  grid: [
    '................',
    '...kk....kk.....',
    '..kkkk..kkkk....',
    '..kkkkkkkkkkk...',
    '..kwwwwwwwwwwk..',
    '..kwkkwwwwkkwk..',
    '..kwwwwkkwwwwk..',
    '..kwwwwwwwwwwk..',
    '...kwwwwwwwwk...',
    '....kkkkkkkk....',
    '..kwwwwwwwwwwk..',
    '.kwwwwwwwwwwwwk.',
    '.kwwkwwwwwwkwwk.',
    '..kkkk....kkkk..',
    '................',
    '................',
  ],
}

/* 信封：14×10，奶油色信纸 + 折线 + 粉色封口 */
export const ENVELOPE = {
  palette: { k: C.ink, w: C.cream, p: C.pink },
  grid: [
    '.kkkkkkkkkkkk.',
    '.kwwwwwwwwwwk.',
    '.kwkwwwwwwkwk.',
    '.kwwkwwwwkwwk.',
    '.kwwwkwwkwwwk.',
    '.kwwwwkkwwwwk.',
    '.kwwwwppwwwwk.',
    '.kwwwwwwwwwwk.',
    '.kwwwwwwwwwwk.',
    '.kkkkkkkkkkkk.',
  ],
}

/* 礼物盒：14×14，奶油黄盒身 + 粉色缎带与蝴蝶结 */
export const GIFT_BOX = {
  palette: { k: C.ink, b: C.butter, p: C.pinkDeep },
  grid: [
    '....pp..pp....',
    '...pppppppp...',
    '....pppppp....',
    '.kkkkkkkkkkkk.',
    '.kbbbbbbbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kkkkkkkkkkkk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kkkkkkkkkkkk.',
  ],
}

/* 小屋：24×20，鼠尾草绿屋顶 + 奶油墙 + 暖黄窗（仅装饰，不可点击） */
export const HOUSE = {
  palette: { r: C.sageDark, w: C.paper, b: C.butter, d: C.sageDark },
  grid: [
    '........................',
    '.........rrrrrr.........',
    '........rrrrrrrr........',
    '.......rrrrrrrrrr.......',
    '......rrrrrrrrrrrr......',
    '.....rrrrrrrrrrrrrr.....',
    '....rrrrrrrrrrrrrrrr....',
    '...rrrrrrrrrrrrrrrrrr...',
    '..rrrrrrrrrrrrrrrrrrrr..',
    '..wwwwwwwwwwwwwwwwwwww..',
    '..wwwwbbwwwwwwwwbbwwww..',
    '..wwwwbbwwwwwwwwbbwwww..',
    '..wwwwwwwwwwwwwwwwwwww..',
    '..wwwwwwwwwwwwwwwwwwww..',
    '..wwwwwwwwddwwwwwwwwww..',
    '..wwwwwwwwddwwwwwwwwww..',
    '..wwwwwwwwddwwwwwwwwww..',
    '..wwwwwwwwddwwwwwwwwww..',
    '..wwwwwwwwddwwwwwwwwww..',
    '........................',
  ],
}

/* 树：16×20，三层树冠 + 树干（仅装饰） */
export const TREE = {
  palette: { s: C.sage, d: C.sageDark, t: C.butterDeep },
  grid: [
    '.....ssssss.....',
    '...ssssssssss...',
    '..ssssssssssss..',
    '.ssssssssssssss.',
    '.ssssssssssssss.',
    '..ssssssssssss..',
    '...dddddddddd...',
    '.....ssssss.....',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '.......tt.......',
    '......tttt......',
  ],
}

/* 头像 · Momo：粉色头发 + 奶油色脸 + 鼠尾草绿上衣 */
export const AVATAR_MOMO = {
  palette: { h: C.pink, f: C.paper, k: C.ink, p: C.pinkDeep, c: C.sage },
  grid: [
    '................',
    '.....hhhhhh.....',
    '...hhhhhhhhhh...',
    '..hhhhhhhhhhhh..',
    '..hhhffffffhhh..',
    '..hhffffffffhh..',
    '..hfkkffffkkfh..',
    '..hhffffffffhh..',
    '..hhffppppffhh..',
    '..hhhffffffhhh..',
    '...hhhhhhhhhh...',
    '....hhhhhhhh....',
    '....cccccccc....',
    '...cccccccccc...',
    '...cccccccccc...',
    '................',
  ],
}

/* 头像 · Yiyi：奶油黄头发 + 奶油色脸 + 天空蓝上衣 */
export const AVATAR_YIYI = {
  palette: { h: C.butterDeep, f: C.paper, k: C.ink, p: C.pinkDeep, c: C.sky },
  grid: [
    '................',
    '.....hhhhhh.....',
    '...hhhhhhhhhh...',
    '..hhhhhhhhhhhh..',
    '..hhhffffffhhh..',
    '..hhffffffffhh..',
    '..hfkkffffkkfh..',
    '..hhffffffffhh..',
    '..hhffppppffhh..',
    '..hhhffffffhhh..',
    '...hhhhhhhhhh...',
    '....hhhhhhhh....',
    '....cccccccc....',
    '...cccccccccc...',
    '...cccccccccc...',
    '................',
  ],
}

/* 爱心：7×7，天数徽章与活动图标复用 */
export const HEART = {
  palette: { p: C.pinkDeep },
  grid: [
    '.pp.pp.',
    'ppppppp',
    'ppppppp',
    '.ppppp.',
    '..ppp..',
    '...p...',
    '.......',
  ],
}

/* 种子：16×16，花盆里只有一颗种子 */
export const PLANT_SEED = {
  palette: { b: C.butter, t: C.butterDeep, d: C.pinkDeep },
  grid: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '.......bb.......',
    '....tttttttt....',
    '....dddddddd....',
    '.....dddddd.....',
    '.....dddddd.....',
    '......dddd......',
  ],
}

/* 幼苗：16×16，两对叶子 */
export const PLANT_SMALL = {
  palette: { s: C.sage, d: C.pinkDeep },
  grid: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '.......ss.......',
    '....ss.ss.ss....',
    '.......ss.......',
    '....ss.ss.ss....',
    '.......ss.......',
    '....dddddddd....',
    '.....dddddd.....',
    '.....dddddd.....',
    '......dddd......',
  ],
}

/* 成长中：16×16，花苞 + 叶子 */
export const PLANT_GROWING = {
  palette: { p: C.pink, s: C.sage, d: C.pinkDeep },
  grid: [
    '................',
    '................',
    '................',
    '................',
    '................',
    '................',
    '......pppp......',
    '.....pppppp.....',
    '......pppp......',
    '.......ss.......',
    '....ss.ss.ss....',
    '.......ss.......',
    '....dddddddd....',
    '.....dddddd.....',
    '.....dddddd.....',
    '......dddd......',
  ],
}

/* 开心的小猫：16×16，眯眼 + 粉色脸颊 */
export const PET_HAPPY = {
  palette: { k: C.ink, w: C.paper, p: C.pink },
  grid: [
    '................',
    '...kk....kk.....',
    '..kkkk..kkkk....',
    '..kkkkkkkkkkk...',
    '..kwwwwwwwwwwk..',
    '..kwwwwwwwwwwk..',
    '..kwwkwwwwkwwk..',
    '..kppwwwwwwppk..',
    '...kwwwwwwwwk...',
    '....kkkkkkkk....',
    '..kwwwwwwwwwwk..',
    '.kwwwwwwwwwwwwk.',
    '.kwwkwwwwwwkwwk.',
    '..kkkk....kkkk..',
    '................',
    '................',
  ],
}

/* 小球：7×7，玩耍时出现 */
export const BALL = {
  palette: { k: C.ink, p: C.pink, w: C.paper },
  grid: [
    '..kkk..',
    '.kpppk.',
    'kppwppk',
    'kpppppk',
    'kpppppk',
    '.kpppk.',
    '..kkk..',
  ],
}

/* 星星：7×7，信件贴纸与礼物装饰 */
export const STAR = {
  palette: { y: C.butterDeep },
  grid: [
    '...y...',
    '...y...',
    '..yyy..',
    'yyyyyyy',
    '..yyy..',
    '...y...',
    '...y...',
  ],
}

/* 礼物盒 · 粉色盒身 + 奶油色缎带 */
export const GIFT_BOX_PINK = {
  palette: { k: C.ink, b: C.pink, p: C.paper },
  grid: [
    '....pp..pp....',
    '...pppppppp...',
    '....pppppp....',
    '.kkkkkkkkkkkk.',
    '.kbbbbbbbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kkkkkkkkkkkk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kkkkkkkkkkkk.',
  ],
}

/* 礼物盒 · 天空蓝盒身 + 奶油色缎带 */
export const GIFT_BOX_SKY = {
  palette: { k: C.ink, b: C.sky, p: C.paper },
  grid: [
    '....pp..pp....',
    '...pppppppp...',
    '....pppppp....',
    '.kkkkkkkkkkkk.',
    '.kbbbbbbbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kkkkkkkkkkkk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kbbbbppbbbbk.',
    '.kkkkkkkkkkkk.',
  ],
}
