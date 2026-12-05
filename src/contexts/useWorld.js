import { useContext } from 'react'
import { WorldContext } from './worldContext.js'

export function useWorld() {
  const value = useContext(WorldContext)
  if (!value) {
    throw new Error('useWorld 必须在 WorldProvider 内使用')
  }
  return value
}
