// The plain site (../cv-website) stays the single source for content: copy it in before dev/build.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
const from = new URL('../../cv-website/', import.meta.url)
const to = new URL('../public/', import.meta.url)
mkdirSync(new URL('legacy/', to), { recursive: true })
for (const f of ['data.js', 'engine.js', 'portrait-data.js']) copyFileSync(new URL(f, from), new URL(`legacy/${f}`, to))
const cv = new URL('assets/CV-Public.pdf', from)
if (existsSync(cv)) copyFileSync(cv, new URL('CV-Public.pdf', to))
else console.warn('CV-Public.pdf not found: run cv-latex/build-public-cv.ps1 first.')

// the live page's own scripts (snapshot in ../site-files)
for (const f of ['app.js', 'portrait.js']) copyFileSync(new URL(`../site-files/${f}`, import.meta.url), new URL(`legacy/${f}`, to))
