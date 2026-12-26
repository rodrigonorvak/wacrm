import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/flows/admin-client', () => ({ supabaseAdmin: vi.fn() }))

import { explainInstagramError, InstagramApiError } from './api'
import { isMetaMediaUrl } from './media'
import { buildInstagramMessage } from './send'

const file = (name: string) => `https://files.test/${name}`

describe('buildInstagramMessage', () => {
  it('sends text and files in the format of Instagram', () => {
    expect(buildInstagramMessage({ messageType: 'text', contentText: 'oi' })).toEqual({ text: 'oi' })
    expect(buildInstagramMessage({ messageType: 'document', mediaUrl: file('a.pdf'), contentText: 'a.pdf' }))
      .toEqual({ attachment: { type: 'file', payload: { url: file('a.pdf') } } })
  })

  it('sends the options of a flow as quick replies', () => {
    expect(buildInstagramMessage({ messageType: 'text', contentText: 'oi', quickReplies: [{ id: 'a', title: 'A' }] }))
      .toEqual({ text: 'oi', quick_replies: [{ content_type: 'text', title: 'A', payload: 'a' }] })
  })

  it('counts the text limit in bytes', () => {
    expect(buildInstagramMessage({ messageType: 'text', contentText: 'a'.repeat(1000) })).toBeTruthy()
    expect(() => buildInstagramMessage({ messageType: 'text', contentText: 'é'.repeat(501) })).toThrow(/limite/)
  })

  it.each([
    [{ messageType: 'template' }, /texto, foto/],
    [{ messageType: 'interactive' }, /texto, foto/],
    [{ messageType: 'image', mediaUrl: file('a.webp') }, /PNG ou JPG/],
    [{ messageType: 'audio', mediaUrl: file('a.ogg') }, /M4A/],
    [{ messageType: 'document', mediaUrl: file('a.docx') }, /PDF/],
    [{ messageType: 'image', mediaUrl: file('a.png'), contentText: 'legenda' }, /legenda/],
    [{ messageType: 'image' }, /arquivo/],
    [{ messageType: 'text', contentText: ' ' }, /texto/],
  ])('refuses what Instagram does not accept: %o', (message, reason) => {
    expect(() => buildInstagramMessage(message)).toThrow(reason)
  })
})

describe('isMetaMediaUrl', () => {
  it.each(['https://lookaside.fbsbx.com/a', 'https://scontent.cdninstagram.com/a', 'https://x.fbcdn.net/a'])(
    'accepts %s', (url) => expect(isMetaMediaUrl(url)).toBe(true))
  it.each([
    'http://lookaside.fbsbx.com/a', 'https://fbsbx.com.evil.test/a', 'https://evilfbsbx.com/a',
    'https://user@fbsbx.com/a', 'https://fbsbx.com:8443/a', 'https://169.254.169.254/a', 'nada',
  ])('refuses %s', (url) => expect(isMetaMediaUrl(url)).toBe(false))
})

describe('errors', () => {
  it('knows when to reconnect and when to try again', () => {
    expect(new InstagramApiError('x', 190).needsReconnect).toBe(true)
    expect(new InstagramApiError('x', 4).temporary).toBe(true)
    expect(new InstagramApiError('x', 100).temporary).toBe(false)
    expect(explainInstagramError(new InstagramApiError('The account owner has disabled access to Instagram Direct Messaging', 200)))
      .toMatch(/Permitir acesso às mensagens/)
  })
})
