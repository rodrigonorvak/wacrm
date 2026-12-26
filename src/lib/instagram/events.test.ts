import { describe, expect, it } from 'vitest'
import { eventKey, flowInput, messageParts, parseInstagramWebhook } from './events'

const event = (values: object) => ({ sender: { id: 'person' }, recipient: { id: 'page' }, timestamp: 1, ...values })
const delivery = (...messaging: unknown[]) => ({ object: 'instagram', entry: [{ id: 'page', messaging }] })

describe('parseInstagramWebhook', () => {
  it('keeps the account that received the event', () => {
    const [parsed] = parseInstagramWebhook(delivery(event({ message: { mid: 'a', text: 'oi' } })))
    expect(parsed).toMatchObject({ externalAccountId: 'page', key: 'message:a' })
  })

  it.each([
    ['another product', { object: 'page', entry: [{ id: 'page', messaging: [event({ message: { mid: 'a' } })] }] }],
    ['a conversation of someone else', delivery({ ...event({ message: { mid: 'a' } }), recipient: { id: 'other' } })],
    ['a comment', { object: 'instagram', entry: [{ id: 'page', changes: [{ field: 'comments' }] }] }],
    ['a notice without identifiers', delivery({ message: { mid: 'a' } }, null, event({}))],
    ['nothing', null],
  ])('ignores %s', (_, body) => expect(parseInstagramWebhook(body)).toEqual([]))

  it('gives the same key to a repeated delivery and different keys to different facts', () => {
    const keys = [
      { message: { mid: 'a', text: 'oi' } },
      { message: { mid: 'a', is_deleted: true } },
      { message_edit: { mid: 'a', num_edit: 1 } },
      { message_edit: { mid: 'a', num_edit: 2 } },
      { reaction: { mid: 'a', action: 'react' } },
      { reaction: { mid: 'a', action: 'unreact' } },
      { postback: { mid: 'a' } },
      { read: { mid: 'a' } },
    ].map((values) => eventKey(event(values)))
    expect(new Set(keys).size).toBe(keys.length)
    expect(eventKey(event({ message: { mid: 'a', text: 'oi' } }))).toBe(keys[0])
  })
})

describe('messageParts', () => {
  const summary = (values: object) =>
    messageParts(event(values)).map((part) => [part.contentType, part.text, part.mediaUrl])

  it('splits files and text into bubbles', () => {
    expect(summary({ message: { mid: 'a', text: 'veja', attachments: [{ type: 'image', payload: { url: 'u' } }] } }))
      .toEqual([['image', null, 'u'], ['text', 'veja', null]])
  })

  it('describes stories without keeping their media', () => {
    expect(summary({ message: { mid: 'a', attachments: [{ type: 'story_mention', payload: { url: 'u' } }] } }))
      .toEqual([['text', 'Mencionou você em um story', null]])
    expect(summary({ message: { mid: 'a', text: 'amei', reply_to: { story: { id: '1', url: 'u' } } } }))
      .toEqual([['text', 'Respondeu ao seu story', null], ['text', 'amei', null]])
  })

  it('never drops a message it cannot show', () => {
    expect(summary({ message: { mid: 'a', is_unsupported: true } }))
      .toEqual([['text', 'Enviou um conteúdo que só abre no Instagram', null]])
  })

  it('keeps which button was pressed', () => {
    expect(messageParts(event({ postback: { mid: 'a', title: 'Quero', payload: 'q1' } }))[0])
      .toMatchObject({ contentType: 'interactive', text: 'Quero', interactiveReplyId: 'q1' })
  })
})

describe('flowInput', () => {
  it('reads texts, tapped options and buttons', () => {
    expect(flowInput(event({ message: { mid: 'a', text: 'oi' } })))
      .toEqual({ kind: 'text', text: 'oi', meta_message_id: 'a' })
    expect(flowInput(event({ message: { mid: 'a', text: 'Preços', quick_reply: { payload: 'pricing' } } })))
      .toMatchObject({ kind: 'interactive_reply', reply_id: 'pricing', reply_title: 'Preços' })
    expect(flowInput(event({ postback: { mid: 'b', title: 'Quero', payload: 'q' } })))
      .toMatchObject({ kind: 'interactive_reply', reply_id: 'q', meta_message_id: 'b' })
  })

  it('ignores a story mention, but not a file', () => {
    const files = (type: string) => event({ message: { mid: 'a', attachments: [{ type, payload: { url: 'x' } }] } })
    expect(flowInput(files('story_mention'))).toBeNull()
    expect(flowInput(files('image'))).toMatchObject({ kind: 'text', text: '' })
  })
})
