import { describe, expect, it } from 'vitest'
import { MISSING_MEDIA_TEXT, parseHistoryEvents, readThread } from './history-events'

const notice = (field: string, value: object) => ({
  entry: [{ id: 'w', changes: [{ field, value: { metadata: { display_phone_number: '+55 11 98888-0000', phone_number_id: 'P' }, ...value } }] }],
})

describe('parseHistoryEvents', () => {
  it('gives the same key to a repeated delivery', () => {
    const body = notice('history', { history: [{ metadata: { progress: 10 }, threads: [] }] })
    const [first] = parseHistoryEvents(body)
    expect(first).toMatchObject({ kind: 'history', phoneNumberId: 'P' })
    expect(parseHistoryEvents(structuredClone(body))[0].key).toBe(first.key)
  })

  it('reads old files and named contacts, and ignores everything else', () => {
    expect(parseHistoryEvents(notice('history', { messages: [{ id: 'm1', type: 'image' }] }))[0]).toMatchObject({ kind: 'media', key: 'media:m1' })
    expect(parseHistoryEvents(notice('smb_app_state_sync', {
      state_sync: [
        { action: 'add', contact: { full_name: 'Maria', phone_number: '5511911112222' } },
        { action: 'remove', contact: { phone_number: '5511900000000' } },
      ],
    }))[0]).toMatchObject({ kind: 'contacts', payload: [{ phone: '5511911112222', name: 'Maria' }] })
    expect(parseHistoryEvents(notice('messages', { messages: [{ id: 'm2', type: 'text' }] }))).toEqual([])
    expect(parseHistoryEvents(null)).toEqual([])
  })
})

describe('readThread', () => {
  const own = '+55 11 98888-0000'
  it('tells who wrote, when, and with which status', () => {
    const read = readThread({
      id: '5511911112222',
      messages: [
        { id: 'a', from: '5511911112222', timestamp: '1700000000', type: 'text', text: { body: 'oi' }, history_context: { status: 'READ' } },
        { id: 'b', from: '5511988880000', timestamp: '1700000060', type: 'text', text: { body: 'olá' }, history_context: { status: 'PLAYED' } },
        { id: 'c', from: '5511988880000', timestamp: '1700000070', type: 'media_placeholder', history_context: { status: 'ERROR' } },
        { id: 'd', from: '5511911112222', timestamp: '1700000080', type: 'reaction' },
        { id: 'e', from: '5511911112222', timestamp: 'x', type: 'text' },
      ],
    }, own)
    expect(read?.unreadable).toBe(1)
    expect(read?.messages).toEqual([
      { id: 'a', from_customer: true, type: 'text', text: 'oi', at: '2023-11-14T22:13:20.000Z', status: 'delivered' },
      { id: 'b', from_customer: false, type: 'text', text: 'olá', at: '2023-11-14T22:14:20.000Z', status: 'read' },
      { id: 'c', from_customer: false, type: 'text', text: MISSING_MEDIA_TEXT, at: '2023-11-14T22:14:30.000Z', status: 'failed' },
    ])
  })

  it('leaves out threads without a number and notes to oneself', () => {
    expect(readThread({ context: { username: 'x' }, messages: [] }, own)).toBeNull()
    expect(readThread({ id: '5511988880000', messages: [] }, own)).toBeNull()
  })
})
