import { MetaAdsError } from '@/lib/meta-ads'

/** A refusal the agent can read and act on. */
export class McpToolError extends Error {}

const clean = (text: string) =>
  text.replace(/EAA[A-Za-z0-9]{10,}/g, '***').replace(/(access_token|appsecret_proof)=[^&\s]+/g, '$1=***')

/** Code and message for the agent. Unexpected failures stay in the server log. */
export function describeError(error: unknown): string {
  if (error instanceof McpToolError) return error.message
  if (error instanceof MetaAdsError) {
    const text = `Erro da Meta${error.code === null ? '' : ` ${error.code}`}: ${clean(error.message)}`
    if (error.expired) return `${text} Conecte o portfólio de novo na Central.`
    if (error.code === 10 || error.code === 200 || error.code === 294) {
      return `${text} Confira se o portfólio foi conectado na Central com a permissão ads_management.`
    }
    return text
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return 'A Meta demorou demais para responder. Se era uma alteração, ela pode ter sido feita: consulte antes de repetir.'
  }
  console.error('[mcp] unexpected failure:', error instanceof Error ? clean(error.message) : error)
  return 'Falha interna no servidor. Se era uma alteração, consulte o estado antes de repetir.'
}
