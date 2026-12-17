// Old Chromium browsers (e.g. Edge 92 still installed on hospital PCs) ignore Tailwind v4 output:
// everything inside @layer is dropped (needs Chromium 99) and oklch()/color-mix() need Chromium 111.
// For every built stylesheet this writes a sibling *.legacy.css with layers unwrapped, colors lowered
// and a transform fallback, and the page loads it only when the browser has no cascade-layer support.
// Modern browsers keep using the original stylesheet unchanged.
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const legacyTargets = 'edge 92, chrome 92'
const legacyName = (fileName) => fileName.replace(/\.css$/, '.legacy.css')

function lowerCss(source) {
  const { transform, browserslistToTargets } = require('lightningcss')
  const browserslist = require('browserslist')
  const postcss = require('postcss')
  const { code } = transform({ filename: 'legacy.css', code: Buffer.from(source), minify: true, targets: browserslistToTargets(browserslist(legacyTargets)) })
  const root = postcss.parse(code.toString())
  // Unwrapped in place: Tailwind emits the layers in cascade order, so source order keeps the same priority.
  root.walkAtRules('layer', (rule) => { if (rule.nodes?.length) rule.replaceWith(rule.nodes); else rule.remove() })
  // The individual `translate` property needs Chromium 104.
  root.walkDecls('translate', (decl) => {
    const parts = decl.value.trim().split(/\s+(?![^(]*\))/)
    if (parts.length >= 1 && parts.length <= 2) decl.cloneBefore({ prop: 'transform', value: `translate(${parts.join(',')})` })
  })
  return root.toString()
}

export function legacyCss() {
  return {
    name: 'legacy-css',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const sheets = Object.values(ctx.bundle ?? {}).filter((file) => file.type === 'asset' && file.fileName.endsWith('.css'))
        if (!sheets.length) return html
        const links = sheets.map((file) => `<link rel="stylesheet" href="/${legacyName(file.fileName)}">`).join('')
        return [{ tag: 'script', injectTo: 'head', children: `if(typeof CSSLayerBlockRule==='undefined')document.write(${JSON.stringify(links)})` }]
      },
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        for (const file of Object.values(bundle)) {
          if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue
          this.emitFile({ type: 'asset', fileName: legacyName(file.fileName), source: lowerCss(String(file.source)) })
        }
      },
    },
  }
}
