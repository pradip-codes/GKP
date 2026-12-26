import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const INVITE_IMAGE = 'https://gharkapaisa.in/team-invite.jpg'
const INVITE_TITLE = 'Join my team on GharKaPaisa'
const INVITE_TEXT = 'Become a partner today and earn highest financial commission payouts!'

// WhatsApp, Telegram etc. read the link preview from the HTML without running JS.
// Cloudflare Pages serves register.html for /register, so partner invite links
// (/register?ref=CODE) get their own preview image. The app itself is unchanged.
function registerPreviewPage() {
  let outDir
  return {
    name: 'register-preview-page',
    apply: 'build',
    configResolved(config) { outDir = path.resolve(config.root, config.build.outDir) },
    async closeBundle() {
      let html = await readFile(path.join(outDir, 'index.html'), 'utf8')
      const replace = (pattern, value) => {
        if (!pattern.test(html)) throw new Error(`register-preview-page: ${pattern} not found in index.html`)
        html = html.replace(pattern, value)
      }
      const setMeta = (attr, key, value) =>
        replace(new RegExp(`<meta ${attr}="${key}" content="[^"]*"`), `<meta ${attr}="${key}" content="${value}"`)

      replace(/<title>[^<]*<\/title>/, `<title>${INVITE_TITLE}</title>`)
      replace(/<link rel="canonical" href="[^"]*"/, '<link rel="canonical" href="https://gharkapaisa.in/register"')
      // No fixed URL here: it would hide the partner's ?ref= code
      replace(/\s*<meta property="og:url"[^>]*>/, '')
      replace(/\s*<meta name="twitter:url"[^>]*>/, '')
      setMeta('name', 'description', INVITE_TEXT)
      for (const [attr, prefix] of [['property', 'og'], ['name', 'twitter']]) {
        setMeta(attr, `${prefix}:title`, INVITE_TITLE)
        setMeta(attr, `${prefix}:description`, INVITE_TEXT)
        setMeta(attr, `${prefix}:image`, INVITE_IMAGE)
        setMeta(attr, `${prefix}:image:alt`, INVITE_TITLE)
      }
      setMeta('property', 'og:image:secure_url', INVITE_IMAGE)
      replace(/<\/head>/, `  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="1536" />
  <meta property="og:image:height" content="1024" />
</head>`)
      await writeFile(path.join(outDir, 'register.html'), html)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), registerPreviewPage()],
  build: {
    outDir: 'build',
    rollupOptions: {
      output: {
        chunkFileNames: 'assets/js/[name]-[hash].js',
        entryFileNames: 'assets/js/[name]-[hash].js',
        assetFileNames: 'assets/[ext]/[name]-[hash].[ext]'
      }
    },
    chunkSizeWarningLimit: 1200
  },
  server: {
    port: 3000,
    proxy: {
      '/api': 'http://localhost:5000'
    }
  }
})
