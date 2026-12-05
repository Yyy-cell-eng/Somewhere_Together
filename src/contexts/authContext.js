import { createContext } from 'react'

/** 认证上下文对象；组件与 hook 分别放在独立文件中，避免 Fast Refresh 警告 */
export const AuthContext = createContext(null)
