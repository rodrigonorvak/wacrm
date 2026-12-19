/** Names and phone area codes of each state. */
const STATES: Record<string, [string, number[]]> = {
  AC: ['Acre', [68]],
  AL: ['Alagoas', [82]],
  AM: ['Amazonas', [92, 97]],
  AP: ['Amapá', [96]],
  BA: ['Bahia', [71, 73, 74, 75, 77]],
  CE: ['Ceará', [85, 88]],
  DF: ['Distrito Federal', [61]],
  ES: ['Espírito Santo', [27, 28]],
  GO: ['Goiás', [62, 64]],
  MA: ['Maranhão', [98, 99]],
  MG: ['Minas Gerais', [31, 32, 33, 34, 35, 37, 38]],
  MS: ['Mato Grosso do Sul', [67]],
  MT: ['Mato Grosso', [65, 66]],
  PA: ['Pará', [91, 93, 94]],
  PB: ['Paraíba', [83]],
  PE: ['Pernambuco', [81, 87]],
  PI: ['Piauí', [86, 89]],
  PR: ['Paraná', [41, 42, 43, 44, 45, 46]],
  RJ: ['Rio de Janeiro', [21, 22, 24]],
  RN: ['Rio Grande do Norte', [84]],
  RO: ['Rondônia', [69]],
  RR: ['Roraima', [95]],
  RS: ['Rio Grande do Sul', [51, 53, 54, 55]],
  SC: ['Santa Catarina', [47, 48, 49]],
  SE: ['Sergipe', [79]],
  SP: ['São Paulo', [11, 12, 13, 14, 15, 16, 17, 18, 19]],
  TO: ['Tocantins', [63]],
}

export const UFS = Object.keys(STATES)
export const stateName = (uf: string) => STATES[uf]?.[0] ?? uf

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/^(?:state of|estado d[eoa])\s+/i, '')
    .trim()
    .toLowerCase()

const BY_NAME = new Map(UFS.map((uf) => [plain(STATES[uf][0]), uf]))
BY_NAME.set('federal district', 'DF')
const BY_AREA = new Map(UFS.flatMap((uf) => STATES[uf][1].map((area) => [area, uf] as const)))

/** Meta writes "São Paulo (state)" and "Federal District". */
export const ufOfRegion = (region: string | undefined): string | null => BY_NAME.get(plain(region ?? '')) ?? null

/** Brazilian numbers only, with or without the 55. */
export function ufOfPhone(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  const local = digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits
  if (local.length !== 10 && local.length !== 11) return null
  return BY_AREA.get(Number(local.slice(0, 2))) ?? null
}
