import { isAccountRole, type AccountRole } from './roles'

export type NewMemberRole = Exclude<AccountRole, 'owner'>

export interface NewMemberInput {
  email: string
  password: string
  fullName: string
  role: NewMemberRole
}

export type NewMemberInputResult =
  | { ok: true; value: NewMemberInput }
  | { ok: false; error: string }

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function parseNewMemberInput(value: unknown): NewMemberInputResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Dados inválidos' }
  }

  const input = value as Record<string, unknown>
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return { ok: false, error: 'Informe um e-mail válido' }
  }

  const password = typeof input.password === 'string' ? input.password : ''
  if (password.length < 12 || password.length > 128) {
    return { ok: false, error: 'A senha temporária precisa ter entre 12 e 128 caracteres' }
  }

  const fullName = typeof input.full_name === 'string' ? input.full_name.trim() : ''
  if (fullName.length > 120) {
    return { ok: false, error: 'O nome pode ter no máximo 120 caracteres' }
  }

  const role = input.role
  if (!isAccountRole(role) || role === 'owner') {
    return { ok: false, error: 'O papel precisa ser administrador, atendente ou visualizador' }
  }

  return { ok: true, value: { email, password, fullName, role } }
}
