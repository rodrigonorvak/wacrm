/**
 * Starting values for a template's body variables. Only a variable right
 * after a greeting ("Olá, {{1}}") is known to be the person's name; the
 * others stay empty for the user to fill in.
 */
export function prefillBodyParams(
  body: string,
  indices: number[],
  contactName?: string | null,
): string[] {
  const firstName = contactName?.trim().split(/\s+/)[0] ?? ''
  const greeted = body.match(/^\s*(?:olá|ola|oi|bom dia|boa tarde|boa noite)[\s,!]+\{\{(\d+)\}\}/i)
  // Contacts without a name may carry the phone number in its place.
  const usable = /\p{L}/u.test(firstName)
  return indices.map((index) => (usable && greeted && Number(greeted[1]) === index ? firstName : ''))
}
