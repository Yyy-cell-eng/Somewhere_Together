import { createClient } from '@supabase/supabase-js'

/**
 * 统一的 Supabase 客户端。
 *
 * 配置来自 .env.local（见 .env.example），不要把 URL 或密钥写死在代码里。
 * 这里只使用 Publishable / anon 级别的公开密钥，禁止放入 service_role 密钥。
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Supabase 配置缺失：请在项目根目录创建 .env.local，并设置 VITE_SUPABASE_URL 与 VITE_SUPABASE_ANON_KEY（可参考 .env.example）。修改环境变量后需要重启开发服务器。',
  )
}

export const supabase = createClient(supabaseUrl, supabaseKey)

export default supabase
