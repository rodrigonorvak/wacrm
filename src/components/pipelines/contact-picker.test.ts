import { describe, expect, it } from 'vitest';
import { contactSearchFilter } from './contact-picker';

describe('contactSearchFilter', () => {
  it('finds a formatted phone by its digits', () => {
    expect(contactSearchFilter('(24) 99986-6588')).toContain('phone.ilike.%24999866588%');
  });
  it('searches a name without touching phones', () => {
    expect(contactSearchFilter('Ana Maria')).toBe('name.ilike.%Ana Maria%,email.ilike.%Ana Maria%');
  });
  it('keeps filter syntax out of the query', () => {
    expect(contactSearchFilter('a),phone.eq.1(')).not.toContain(')');
    expect(contactSearchFilter('a')).toBeNull();
  });
});
