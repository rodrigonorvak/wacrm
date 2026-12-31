import { describe, expect, it } from 'vitest'
import { canEnterCentral, isCentralAppLaunch, isCentralLoginPath, isCentralPanelPath } from './central'

describe('Central Malybo access', () => {
  it('lets in only the active master admin and collaborators', () => {
    expect(canEnterCentral({ role: 'super_admin', active: true })).toBe(true)
    expect(canEnterCentral({ role: 'super_admin', active: false })).toBe(false)
    expect(canEnterCentral({ role: 'collaborator', active: true })).toBe(true)
    expect(canEnterCentral({ role: 'collaborator', active: false })).toBe(false)
    expect(canEnterCentral({ role: 'support', active: true })).toBe(false)
    expect(canEnterCentral(null)).toBe(false)
  })

  it('tells the panel from its login', () => {
    expect(isCentralPanelPath('/central')).toBe(true)
    expect(isCentralPanelPath('/central/anuncios/mapa')).toBe(true)
    expect(isCentralPanelPath('/central/login')).toBe(false)
    expect(isCentralPanelPath('/centralizar')).toBe(false)
    expect(isCentralPanelPath('/admin')).toBe(false)
    expect(isCentralLoginPath('/central/login')).toBe(true)
  })

  it('recognizes the Malybo Gestão app, not the CRM app', () => {
    expect(isCentralAppLaunch('android-app://br.com.malybo.gestao/', new URLSearchParams())).toBe(true)
    expect(isCentralAppLaunch(null, new URLSearchParams('app=1'))).toBe(true)
    expect(isCentralAppLaunch('android-app://br.com.malybo.crm/', new URLSearchParams())).toBe(false)
  })
})
