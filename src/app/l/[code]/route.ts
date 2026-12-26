import { supabaseAdmin } from '@/lib/flows/admin-client'

/** Who only looks at the link to draw its preview. */
const ROBOT = /bot|crawl|spider|facebookexternalhit|facebookcatalog|meta-external|whatsapp\/|preview|slurp/i

/** Opens the site of a flow button and counts the click. */
async function open(request: Request, code: string, click: boolean) {
  const { data: url, error } = /^[a-f0-9]{12}$/.test(code)
    ? await supabaseAdmin().rpc('open_flow_link', {
        p_code: code, p_count: click && !ROBOT.test(request.headers.get('user-agent') ?? ''),
      })
    : { data: null, error: null }
  if (error) console.error('[flows] link not opened:', error.message)
  if (typeof url !== 'string') {
    return new Response('Este link não existe mais.', { status: error ? 503 : 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
  return new Response(null, {
    status: 302,
    // Kept nowhere, so every click passes here.
    headers: { Location: url, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  })
}

type Context = { params: Promise<{ code: string }> }
export const GET = async (request: Request, { params }: Context) => open(request, (await params).code, true)
export const HEAD = async (request: Request, { params }: Context) => open(request, (await params).code, false)
