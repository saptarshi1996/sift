import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeClipboard } from './clipboard.ts'

/** A stand-in for the hidden textarea the fallback creates. */
function fakeDocument(opts: { copied?: boolean; throws?: boolean } = {}) {
  const made: { value: string; attrs: Record<string, string>; style: { cssText: string }; selected: boolean; removed: boolean }[] = []
  const doc = {
    createElement: (tag: string) => {
      if (opts.throws) throw new Error('no dom')
      expect(tag).toBe('textarea')
      const t = {
        value: '',
        attrs: {} as Record<string, string>,
        style: { cssText: '' },
        selected: false,
        removed: false,
        setAttribute(k: string, v: string) {
          this.attrs[k] = v
        },
        select() {
          this.selected = true
        },
        remove() {
          this.removed = true
        },
      }
      made.push(t)
      return t
    },
    body: { appendChild: vi.fn() },
    execCommand: vi.fn(() => opts.copied ?? true),
  }
  return { doc, made }
}

afterEach(() => vi.unstubAllGlobals())

describe('writeClipboard', () => {
  it('uses the clipboard API when it works', async () => {
    const writeText = vi.fn(() => Promise.resolve())
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const { doc } = fakeDocument()
    vi.stubGlobal('document', doc)

    expect(await writeClipboard('hello')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')
    expect(doc.execCommand).not.toHaveBeenCalled()
  })

  it('falls back to a hidden textarea and execCommand when the API rejects', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('blocked')) } })
    const { doc, made } = fakeDocument()
    vi.stubGlobal('document', doc)

    expect(await writeClipboard('hello')).toBe(true)
    expect(doc.execCommand).toHaveBeenCalledWith('copy')
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject({ value: 'hello', selected: true, removed: true })
    expect(made[0].attrs).toEqual({ readonly: '' })
    expect(doc.body.appendChild).toHaveBeenCalledWith(made[0])
  })

  it('falls back when navigator.clipboard is missing', async () => {
    vi.stubGlobal('navigator', {})
    const { doc } = fakeDocument()
    vi.stubGlobal('document', doc)

    expect(await writeClipboard('x')).toBe(true)
    expect(doc.execCommand).toHaveBeenCalledOnce()
  })

  it('reports failure when execCommand refuses, and still cleans up', async () => {
    vi.stubGlobal('navigator', {})
    const { doc, made } = fakeDocument({ copied: false })
    vi.stubGlobal('document', doc)

    expect(await writeClipboard('x')).toBe(false)
    expect(made[0].removed).toBe(true)
  })

  it('reports failure when the fallback itself throws', async () => {
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('document', fakeDocument({ throws: true }).doc)

    expect(await writeClipboard('x')).toBe(false)
  })
})
