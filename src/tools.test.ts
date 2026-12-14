import { describe, expect, it } from 'vitest'
import { extractAny, extractMedia, extractPost } from './lib/extract.ts'
import { normalizePostUrl, normalizeStoryUrl } from './lib/normalize.ts'
import { BASE, TOOLS } from './tools.ts'

const tool = (id: string) => TOOLS.find((t) => t.id === id)!

describe('TOOLS', () => {
  it('has Stories, Posts and Sift Media, in that order, with unique ids', () => {
    expect(TOOLS.map((t) => t.id)).toEqual(['stories', 'posts', 'sift-media'])
    expect(TOOLS.map((t) => t.title)).toEqual(['Stories', 'Posts', 'Sift Media'])
    expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length)
  })

  it('wires each tool to its own extractor and link checker', () => {
    expect(tool('stories').extract).toBe(extractMedia)
    expect(tool('posts').extract).toBe(extractPost)
    expect(tool('sift-media').extract).toBe(extractAny)
    expect(tool('stories').steps?.normalize).toBe(normalizeStoryUrl)
    expect(tool('posts').steps?.normalize).toBe(normalizePostUrl)
  })

  it('gives Stories and Posts the three-panel flow and Sift Media the bookmark instead', () => {
    expect(tool('stories').steps).toBeDefined()
    expect(tool('stories').bookmark).toBeUndefined()
    expect(tool('posts').steps).toBeDefined()
    expect(tool('sift-media').steps).toBeUndefined()
    expect(tool('sift-media').bookmark?.instruction).toBeTruthy()
  })

  it('shows the generated link as a view-source link', () => {
    for (const id of ['stories', 'posts']) {
      expect(tool(id).steps!.source('https://x.example.test/a/')).toBe('view-source:https://x.example.test/a/')
    }
  })

  it('gives every tool an icon, a noun and non-empty instruction text', () => {
    for (const t of TOOLS) {
      expect(typeof t.Icon).toBe('function')
      expect(t.noun).toBeTruthy()
      if (t.steps) {
        for (const text of [t.steps.instruction, t.steps.placeholder, t.steps.sourceStep, t.steps.sourcePlaceholder, t.steps.pasteStep, t.steps.pastePlaceholder]) {
          expect(text.length).toBeGreaterThan(0)
        }
      }
    }
  })

  it('exports the site base path, ending with a slash', () => {
    expect(BASE.endsWith('/')).toBe(true)
  })
})
