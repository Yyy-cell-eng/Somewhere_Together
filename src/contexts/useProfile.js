import { useContext } from 'react'
import { ProfileContext } from './profileContext.js'

export function useProfile() {
  const value = useContext(ProfileContext)
  if (!value) {
    throw new Error('useProfile 必须在 ProfileProvider 内使用')
  }
  return value
}
