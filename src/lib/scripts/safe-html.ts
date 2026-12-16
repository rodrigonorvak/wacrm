const BLOCKED =
  'script, iframe, frame, object, embed, link, meta, base, form, svg, math, template, noscript, noembed, noframes, xmp, plaintext, textarea, title'
const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'poster', 'background', 'ping'])
const SAFE_URL = /^(https?:|mailto:|tel:|#|\/(?!\/)|data:image\/(png|jpe?g|gif|webp);)/i

/**
 * Scripts are written in the master panel, now also by collaborators, and shown
 * inside the client's CRM: the text and layout stay, anything that runs goes.
 */
export function withoutScripts(html: string): string {
  if (!html || typeof DOMParser === 'undefined') return ''
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  body.querySelectorAll(BLOCKED).forEach((node) => node.remove())
  body.querySelectorAll('*').forEach((node) => {
    for (const { name, value } of [...node.attributes]) {
      const runs = name.startsWith('on') || name === 'srcdoc' || name === 'srcset'
      if (runs || (URL_ATTRIBUTES.has(name) && !SAFE_URL.test(value.trim()))) node.removeAttribute(name)
    }
  })
  return body.innerHTML
}
