import { env } from './env'
import { getState } from '../lib/store'

export type AIMode = 'proxy' | 'local'

export function getProxyUrl(): string {
  return env.aiUrl
}

export function getAIMode(): AIMode {
  if (!getState().settings.aiEnabled) return 'local'
  if (getProxyUrl()) return 'proxy'
  return 'local'
}

const INSTALL_ID_STORAGE = 'nn.installId'

/**
 * A random ID for this installation, sent to the AI server so it can limit how
 * often one phone calls it. It identifies nothing about the person, and a new
 * one is made if it is ever lost.
 */
export function getInstallId(): string {
  try {
    let id = localStorage.getItem(INSTALL_ID_STORAGE)
    if (!id || !/^[0-9a-f-]{36}$/.test(id)) {
      id = crypto.randomUUID()
      localStorage.setItem(INSTALL_ID_STORAGE, id)
    }
    return id
  } catch {
    return crypto.randomUUID()
  }
}
