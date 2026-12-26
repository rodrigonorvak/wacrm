import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { loadAiConfig } from '@/lib/ai/config'
import { generateReply } from '@/lib/ai/generate'
import { AiError } from '@/lib/ai/types'
import { logAiUsage } from '@/lib/ai/usage'
import { supabaseAdmin } from '@/lib/flows/admin-client'
import { AI_CONTEXT_MAX, AI_GOAL_MAX } from '@/lib/flows/logic'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'

export const maxDuration = 60

/** Writes the context of an AI step from its goal. Nothing is saved. */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('agent')
    for (const limit of [
      checkRateLimit(`flow-ai-step:${userId}`, RATE_LIMITS.aiDraft),
      checkRateLimit(`flow-ai-step-acct:${accountId}`, RATE_LIMITS.aiDraftAccount),
    ]) if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as { goal?: unknown; context?: unknown; channel?: unknown } | null
    const goal = typeof body?.goal === 'string' ? body.goal.trim().slice(0, AI_GOAL_MAX) : ''
    const context = typeof body?.context === 'string' ? body.context.trim().slice(0, AI_CONTEXT_MAX) : ''
    if (!goal) return NextResponse.json({ error: 'Descreva o objetivo primeiro' }, { status: 400 })

    const config = await loadAiConfig(supabase, accountId)
    if (!config) return NextResponse.json({ error: 'A IA da sua empresa está desligada. Ligue em Agentes de IA.' }, { status: 409 })
    const { text, usage } = await generateReply({
      config,
      systemPrompt: [
        `Você escreve instruções para um atendente virtual que conversa com clientes pelo ${body?.channel === 'instagram' ? 'Instagram' : 'WhatsApp'}.`,
        config.systemPrompt?.trim() && `Sobre a empresa:\n${config.systemPrompt.trim()}`,
        'Escreva em português do Brasil, em frases curtas e diretas, sem título e sem formatação. Diga: como começar a conversa, o que perguntar e em que ordem, o tom, o que evitar e quando o objetivo está cumprido.',
        'Não invente nada sobre a empresa, preços ou prazos. Quando faltar uma informação importante, escreva entre colchetes o que a pessoa deve completar.',
        'No máximo 1500 caracteres. Responda só com as instruções.',
      ].filter(Boolean).join('\n\n'),
      messages: [{ role: 'user', content: `Objetivo: ${goal}${context ? `\n\nInstruções atuais, para melhorar:\n${context}` : ''}` }],
    })
    void logAiUsage(supabaseAdmin(), { accountId, conversationId: null, mode: 'draft', provider: config.provider, model: config.model, usage })
    if (!text.trim()) return NextResponse.json({ error: 'A IA não respondeu. Tente de novo.' }, { status: 502 })
    return NextResponse.json({ context: text.trim().slice(0, AI_CONTEXT_MAX) })
  } catch (error) {
    if (error instanceof AiError) return NextResponse.json({ error: error.message }, { status: error.status })
    return toErrorResponse(error)
  }
}
