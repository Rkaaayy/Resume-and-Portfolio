export {}
declare global {
  type Chunk = { id: string; title: string; when: string; short?: string; answer: string }
  type Action = { label: string; href?: string; open?: string }
  type Answer = { kind: string; intent: string; text: string; reason?: string; bullets?: Chunk[]; actions?: Action[]; follow?: string[]; hits: { c: Chunk }[]; topId?: string }
  const Engine: { ask: (q: string, ctx: { lastId?: string }) => Promise<Answer> }
  const TRY_PROMPTS: string[]
  const SKILLDB: { name: string; note: string; ids: string[] }[]
  const PORTRAIT: { w: number; h: number; rgb: string }
}
