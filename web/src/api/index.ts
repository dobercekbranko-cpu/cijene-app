import { createHttpApi } from './client'
import { createMockApi } from './mock/mockApi'
import type { CijeneApi } from './types'

export * from './types'
export { ApiError } from './client'

/**
 * Pick the data source from build settings (see web/.env.example):
 * VITE_USE_MOCK=false and VITE_API_BASE_URL set -> real API; anything else -> sample data.
 */
export function chooseApi(env: { VITE_USE_MOCK?: string; VITE_API_BASE_URL?: string }): CijeneApi {
  const base = (env.VITE_API_BASE_URL ?? '').trim()
  const useMock = (env.VITE_USE_MOCK ?? 'true').trim().toLowerCase() !== 'false'
  if (useMock || !base) return createMockApi()
  return createHttpApi(base)
}

export const api: CijeneApi = chooseApi(import.meta.env as unknown as Record<string, string>)
