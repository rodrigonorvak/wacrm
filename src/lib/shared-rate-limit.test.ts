import { describe, expect, it, vi } from 'vitest';
import { limitPublicRequest } from './shared-rate-limit';

const dbWith = (result: { data: unknown; error: unknown }) => {
  const rpc = vi.fn(async (_name: string, _args: { p_key: string }) => result);
  return { db: { rpc } as never, rpc };
};

describe('limitPublicRequest', () => {
  it('libera até o limite e não grava o IP em texto', async () => {
    const { db, rpc } = dbWith({ data: 5, error: null });
    expect(await limitPublicRequest(db, 'a', '203.0.113.9', 5)).toBeNull();
    expect(rpc.mock.calls[0][1].p_key).not.toContain('203.0.113.9');
  });
  it('bloqueia com 429 quando outra instância já gastou o limite', async () => {
    const { db } = dbWith({ data: 6, error: null });
    const response = await limitPublicRequest(db, 'b', 'x', 5);
    expect(response?.status).toBe(429);
    expect(response?.headers.get('Retry-After')).toBe('60');
  });
  it('se o banco falhar, usa o limite em memória', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db } = dbWith({ data: null, error: { message: 'x' } });
    expect(await limitPublicRequest(db, 'c', 'x', 1)).toBeNull();
    expect((await limitPublicRequest(db, 'c', 'x', 1))?.status).toBe(429);
  });
});
