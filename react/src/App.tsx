/* The live page's own markup and styles (site/, snapshot of commit 8724472), with glass controls
   placed into it. The page's original script (app.js) still runs the résumé search, map, trace and
   evals: the glass controls drive its hidden buttons. */
import { Field, FieldLabel } from '@ui-sdk/react/field'
import { memo, useEffect, useLayoutEffect, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  GlassActionButton, GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassCard,
  GlassSlideToConfirm, GlassTabs,
} from '@/components/liquid-glass'
import { RangeSlider } from '@/components/liquid-glass/controls/RangeSlider'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { GlassAccordion, GlassAccordionContent, GlassAccordionItem, GlassAccordionTrigger } from '@/components/liquid-glass/glass-accordion'
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogFooter, GlassDialogTitle, createDialogController } from '@/components/liquid-glass/glass-dialog'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverDescription, GlassPopoverTitle, GlassPopoverTrigger } from '@/components/liquid-glass/glass-popover'
import { GlassSearch, type GlassSearchLayer } from '@/components/liquid-glass/glass-search'
import { GlassToaster, toast } from '@/components/liquid-glass/glass-toast'
import raw from './site/page.html?raw'

const EMAIL = 'rkhrishi007@gmail.com'
const thesis = createDialogController()
const openThesis = () => void thesis.open()
const open = (url: string) => () => window.open(url, '_blank', 'noopener')
const click = (selector: string) => () => document.querySelector<HTMLElement>(selector)?.click()
const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
// the deploy adds ?v=<commit> to the page's script tags; reuse it for what is loaded from here
const VERSION = document.querySelector<HTMLScriptElement>('script[src*="legacy/data.js"]')?.src.split('?')[1]
const fresh = (url: string) => (VERSION ? `${url}?${VERSION}` : url)
const CV = { href: fresh('./CV-Public.pdf'), download: 'Hrishikesh-Rama-Krishna-CV.pdf' }

/* ---------- prepare the page once: cut out what glass replaces, leave a slot for it ---------- */
function prepare(source: string) {
  const root = new DOMParser().parseFromString(source, 'text/html').body
  const q = (s: string) => root.querySelector<HTMLElement>(s)!
  const slot = (name: string) => {
    const el = root.ownerDocument.createElement('div')
    el.dataset.slot = name
    return el
  }
  const bridge = (s: string) => q(s).classList.add('bridge')
  const fill = (s: string, name: string) => q(s).replaceChildren(slot(name))

  const dialog = q('#thesisDialog')
  const thesisHtml = dialog.innerHTML.slice(dialog.innerHTML.indexOf('<h3>The question</h3>'))
  dialog.remove()

  fill('header.top nav', 'nav')
  bridge('#themeBtn'); q('#themeBtn').after(slot('theme'))

  fill('.hero .cta', 'hero-cta')
  q('.portrait').append(slot('detail'))

  bridge('#chips'); q('#chips').before(slot('prompts'))
  bridge('#askForm'); q('#askForm').after(slot('askbox'))
  bridge('#semBtn'); q('#semBtn').before(slot('sem'))
  bridge('#runEvals'); q('#runEvals').before(slot('run'))

  q('#log .sec-head').after(slot('filter'))

  const projects = [...root.querySelectorAll('.cards > article')].map((card) => ({
    title: card.querySelector('h3')!.textContent!,
    feature: card.classList.contains('feature'),
    html: [...card.querySelectorAll(':scope > :not(header, footer)')].map((e) => e.outerHTML).join(''),
    stack: card.querySelector('footer span')!.textContent!,
    url: card.querySelector('footer a')?.getAttribute('href'),
  }))
  q('.cards').replaceWith(slot('cards'))

  const bachelor = [...root.querySelectorAll('.mini')].map((m) => ({
    title: m.querySelector('h3')!.textContent!,
    html: [...m.querySelectorAll(':scope > :not(.tag, h3)')].map((e) => e.outerHTML).join(''),
  }))
  q('.mini-grid').replaceWith(slot('bachelor'))

  bridge('#tokens'); bridge('#attn'); q('#tokens').before(slot('skills'))

  const copy = q('#copyMail')
  copy.classList.add('bridge')
  copy.parentElement!.replaceChildren(slot('contact'), copy)

  q('footer.foot').innerHTML = '<span>© 2026 Hrishikesh Rama Krishna</span>'
  return { html: { __html: root.innerHTML }, thesisHtml, projects, bachelor }
}

// the glass kit reads data-theme, so it must be set before anything draws
document.documentElement.dataset.theme ??= matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'

const site = prepare(raw)
const Page = memo(() => <div id="site" dangerouslySetInnerHTML={site.html} />)

/* ---------- the glass controls ---------- */
const SECTIONS = [
  { value: 'ask', label: 'Ask' },
  { value: 'log', label: 'Experience' },
  { value: 'work', label: 'Projects' },
  { value: 'stack', label: 'Stack' },
  { value: 'contact', label: 'Contact' },
]

function Nav() {
  const [at, setAt] = useState<string | null>(null)
  useEffect(() => {
    const spy = () => {
      const line = window.innerHeight * 0.4
      let current: string | null = null
      for (const s of SECTIONS) {
        const el = document.getElementById(s.value)
        if (el && el.getBoundingClientRect().top < line) current = s.value
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = 'contact'
      setAt(current)
    }
    window.addEventListener('scroll', spy, { passive: true })
    return () => window.removeEventListener('scroll', spy)
  }, [])
  return <GlassTabs aria-label="Sections" size="sm" options={SECTIONS} value={at} onValueChange={(v) => { setAt(v); go(v) }} />
}

function Detail() {
  const [detail, setDetail] = useState(3)
  return (
    <div className="detail">
      <p><b>fig. 0</b> Portrait rendered from {['~500', '~1,100', '~4,400'][detail - 1]} code characters. Move your cursor over it.</p>
      <RangeSlider label="Portrait detail" color="#c8102e" size="sm" min={1} max={3} step={1} value={detail}
        onChange={(v) => { setDetail(v); (window as unknown as { setPortraitStep?: (n: number) => void }).setPortraitStep?.(4 - v) }} />
    </div>
  )
}

/* Hands a question to the page's own search, so its trace, map and citations respond. */
function ask(question: string) {
  const input = document.getElementById('askInput') as HTMLInputElement
  input.value = question
  ;(document.getElementById('askForm') as HTMLFormElement).requestSubmit()
}

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={d} /></svg>
)

function Prompts() {
  const layers: GlassSearchLayer[] = [
    { value: 'questions', label: 'Questions', icon: <Icon d="M9 9a3 3 0 1 1 4 2.8c-.7.3-1 .9-1 1.7M12 18v.1" />, items: TRY_PROMPTS.map((q) => ({ value: q, label: q })) },
    { value: 'skills', label: 'Skills', icon: <Icon d="m8 7-5 5 5 5m8-10 5 5-5 5" />, items: SKILLDB.map((s) => ({ value: `Do you know ${s.name}?`, label: s.name })) },
  ]
  return (
    <div className="prompts">
      <GlassSearch label="Search questions and skills" placeholder="Search questions and skills" layers={layers} onAction={(item) => ask(item.value)} className="w-full" />
      <div className="prompt-row">
        {TRY_PROMPTS.map((q) => <GlassButton key={q} size="sm" onClick={() => ask(q)}>{q}</GlassButton>)}
      </div>
    </div>
  )
}

function AskBox() {
  const [question, setQuestion] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (question.trim()) ask(question)
    setQuestion('')
  }
  return (
    <form className="askbox" onSubmit={submit}>
      <Field className="askbox-field">
        <FieldLabel className="sr-only">Ask a question</FieldLabel>
        <GlassInput size="lg" value={question} onValueChange={(v) => setQuestion(String(v))} placeholder="Ask in your own words" maxLength={200} />
      </Field>
      <GlassButton type="submit" size="lg" material="tinted" className="bg-[#c8102e] text-white">Send</GlassButton>
    </form>
  )
}

function SemanticSwitch() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    const btn = document.getElementById('semBtn')!
    const watch = new MutationObserver(() => setOn(btn.getAttribute('aria-pressed') === 'true'))
    watch.observe(btn, { attributes: true, attributeFilter: ['aria-pressed'] })
    return () => watch.disconnect()
  }, [])
  return <Switch label="Semantic mode" color="#c8102e" size="sm" checked={on} onChange={click('#semBtn')} />
}

function Filter() {
  const [kind, setKind] = useState('all')
  return (
    <div className="filter">
      <GlassTabs aria-label="Show" options={[{ value: 'all', label: 'All' }, { value: 'work', label: 'Work' }, { value: 'study', label: 'Study' }, { value: 'esports', label: 'eSports' }]}
        value={kind} onValueChange={(v) => { setKind(v); document.getElementById('gitlog')!.dataset.filter = v }} />
    </div>
  )
}

function Skills() {
  return (
    <div className="skills">
      {SKILLDB.map((s) => (
        <GlassPopover key={s.name}>
          <GlassPopoverTrigger>{s.name}</GlassPopoverTrigger>
          <GlassPopoverContent>
            <GlassPopoverTitle>{s.name}</GlassPopoverTitle>
            <GlassPopoverDescription>{s.note}</GlassPopoverDescription>
            <GlassPopoverClose>Close</GlassPopoverClose>
          </GlassPopoverContent>
        </GlassPopover>
      ))}
    </div>
  )
}

function ContactActions() {
  // the toaster is mounted only once needed: its empty container leaves a hairline on the page
  const [toaster, setToaster] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(EMAIL)
    setToaster(true)
    setTimeout(() => toast.success('Email copied'), 100)
  }
  return (
    <div className="contact-actions">
      {toaster && <GlassToaster />}
      <div className="row">
        <GlassActionButton size="lg" material="tinted" className="bg-[#c8102e] text-white" pendingLabel="Copying" successLabel="Copied" resetAfter={2500} onAction={copy}>Copy email</GlassActionButton>
        <GlassButtonGroup aria-label="Profiles" size="lg">
          <GlassButtonGroupItem onClick={open('https://github.com/Rkaaayy')}>GitHub</GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem onClick={open('https://www.linkedin.com/in/rkhrishi/')}>LinkedIn</GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <div className="slide">
        <GlassSlideToConfirm successLabel="Opening your mail app" onConfirm={async () => { window.location.href = `mailto:${EMAIL}` }}>Slide to write to me</GlassSlideToConfirm>
      </div>
    </div>
  )
}

/* ---------- run the page's scripts after it is in the document ---------- */
function runPageScripts() {
  const w = window as unknown as { __pageScripts?: boolean }
  if (w.__pageScripts) return
  w.__pageScripts = true
  for (const name of ['portrait.js', 'app.js']) {
    const script = document.createElement('script')
    script.src = fresh(`./legacy/${name}`)
    script.async = false
    document.body.append(script)
  }
}

export function App() {
  const [slots, setSlots] = useState<Record<string, HTMLElement>>({})
  useLayoutEffect(() => {
    const found: Record<string, HTMLElement> = {}
    document.querySelectorAll<HTMLElement>('#site [data-slot]').forEach((el) => { found[el.dataset.slot!] = el })
    setSlots(found)
    runPageScripts()
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('[data-open="thesis"]') && !target.closest('a, button')) openThesis()
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  const into = (name: string, node: ReactNode) => slots[name] && createPortal(node, slots[name], name)

  return (
    <>
      <Page />
      {into('nav', <Nav />)}
      {into('theme', <GlassButton size="sm" aria-label="Toggle light and dark theme" onClick={click('#themeBtn')}>◐</GlassButton>)}
      {into('status', (
        <GlassCard className="status-pill w-fit rounded-full">
          <p><span className="pulse" /> Writing my Master’s thesis · open to full-time roles</p>
        </GlassCard>
      ))}
      {into('hero-cta', (
        <>
          <GlassButton asChild size="md" material="tinted" className="bg-[#c8102e] text-white"><a {...CV}>Download CV</a></GlassButton>
          <GlassButton size="md" onClick={() => go('ask')}>Ask my résumé</GlassButton>
          <GlassButtonGroup aria-label="Profiles" size="md">
            <GlassButtonGroupItem onClick={open('https://github.com/Rkaaayy')}>GitHub</GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem onClick={open('https://www.linkedin.com/in/rkhrishi/')}>LinkedIn</GlassButtonGroupItem>
          </GlassButtonGroup>
        </>
      ))}
      {into('detail', <Detail />)}
      {into('prompts', <Prompts />)}
      {into('askbox', <AskBox />)}
      {into('sem', <SemanticSwitch />)}
      {into('run', <GlassButton size="sm" onClick={click('#runEvals')}>Run the 32 test questions</GlassButton>)}
      {into('filter', <Filter />)}
      {into('cards', (
        <div className="cards">
          {site.projects.map((p) => (
            <GlassCard key={p.title} className={p.feature ? 'gcard feature' : 'gcard'} material={p.feature ? 'tinted' : 'clear'}
              tint={p.feature ? undefined : 0.35} data-open={p.feature ? 'thesis' : undefined}>
              <article className={p.feature ? 'card feature' : 'card'}>
                <header><h3>{p.title}</h3></header>
                <div className="card-body" dangerouslySetInnerHTML={{ __html: p.html }} />
                <footer>
                  {p.feature && <GlassButton size="sm" material="tinted" className="bg-[#c8102e] text-white" onClick={openThesis}>Read the thesis summary</GlassButton>}
                  {p.url && <GlassButton asChild size="sm"><a href={p.url} target="_blank" rel="noopener">Source on GitHub</a></GlassButton>}
                  <span>{p.stack}</span>
                </footer>
              </article>
            </GlassCard>
          ))}
        </div>
      ))}
      {into('bachelor', (
        <GlassAccordion variant="tiles">
          {site.bachelor.map((b) => (
            <GlassAccordionItem key={b.title} value={b.title}>
              <GlassAccordionTrigger>{b.title}</GlassAccordionTrigger>
              <GlassAccordionContent><div className="mini-body" dangerouslySetInnerHTML={{ __html: b.html }} /></GlassAccordionContent>
            </GlassAccordionItem>
          ))}
        </GlassAccordion>
      ))}
      {into('skills', <Skills />)}
      {into('contact', <ContactActions />)}

      <GlassDialog controller={thesis}>
        <GlassDialogContent className="thesis-pane" tint={0.94} dim={0.4}>
          <GlassDialogTitle>How well do large language models choose actions in planning?</GlassDialogTitle>
          <div className="thesis-body" dangerouslySetInnerHTML={{ __html: site.thesisHtml }} />
          <GlassDialogFooter>
            <GlassDialogClose className="!bg-[#c8102e] !text-white">Done</GlassDialogClose>
          </GlassDialogFooter>
        </GlassDialogContent>
      </GlassDialog>
    </>
  )
}
