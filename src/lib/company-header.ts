/** Company the screen is showing, so the server can refuse any other. */
export const COMPANY_HEADER = 'x-crm-company'

export function companyHeaders(accountId: string | null): Record<string, string> {
  return accountId ? { [COMPANY_HEADER]: accountId } : {}
}
