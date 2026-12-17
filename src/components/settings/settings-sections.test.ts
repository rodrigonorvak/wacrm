import { describe, expect, it } from 'vitest';

import { movedSection, resolveSection, sectionsOf } from './settings-sections';

describe('settings sections', () => {
  it('sends old addresses to where the thing lives now', () => {
    expect(movedSection('security')).toBe('/settings?tab=profile');
    expect(movedSection('members')).toBe('/settings?tab=company');
    expect(movedSection('whatsapp')).toBe('/settings?tab=plugins&plugin=whatsapp');
    expect(movedSection('meta-integrations')).toBe('/settings?tab=plugins&plugin=meta');
    expect(movedSection('tags')).toBe('/contacts?abrir=etiquetas');
    expect(movedSection('custom-fields')).toBe('/contacts?abrir=campos');
    expect(movedSection('quick-replies')).toBe('/inbox');
  });

  it('leaves current and unknown names alone', () => {
    expect(movedSection('profile')).toBeNull();
    expect(movedSection(null)).toBeNull();
    expect(movedSection('constructor')).toBeNull();
    expect(resolveSection('plugins')).toBe('plugins');
    expect(resolveSection('nada')).toBe('overview');
  });

  it('keeps Apps and API Keys for the master only', () => {
    expect(sectionsOf('platform', false)).toEqual([]);
    expect(sectionsOf('platform', true)).toEqual(['apps', 'api']);
  });
});
