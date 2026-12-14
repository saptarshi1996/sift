// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TOOLS } from '../tools.ts'
import Sidebar from './Sidebar.tsx'

afterEach(cleanup)

/** Clicks and tells whether the app already called preventDefault; then cancels so jsdom doesn't try to navigate. */
function click(el: Element, init?: MouseEventInit): boolean {
  let handled = false
  const last = (e: Event) => {
    handled = e.defaultPrevented
    e.preventDefault()
  }
  document.addEventListener('click', last)
  fireEvent.click(el, init)
  document.removeEventListener('click', last)
  return handled
}

describe('Sidebar', () => {
  it('lists every tool as a real link to its own path', () => {
    render(<Sidebar active="stories" onSelect={() => {}} />)
    for (const t of TOOLS) {
      const link = screen.getByRole('link', { name: t.title })
      expect(link.getAttribute('href')).toBe(`/${t.id}`)
    }
    expect(screen.getAllByRole('link')).toHaveLength(TOOLS.length)
  })

  it('marks only the active tool as the current page', () => {
    render(<Sidebar active="posts" onSelect={() => {}} />)
    expect(screen.getByRole('link', { name: 'Posts' }).getAttribute('aria-current')).toBe('page')
    expect(screen.getByRole('link', { name: 'Stories' }).hasAttribute('aria-current')).toBe(false)
    expect(screen.getByRole('link', { name: 'Posts' }).className).toContain('active')
  })

  it('selects a tool on a plain click without following the link', () => {
    const onSelect = vi.fn()
    render(<Sidebar active="stories" onSelect={onSelect} />)
    const handled = click(screen.getByRole('link', { name: 'Sift Media' }))
    expect(onSelect).toHaveBeenCalledWith('sift-media')
    expect(handled).toBe(true)
  })

  it.each([['metaKey'], ['ctrlKey'], ['shiftKey'], ['altKey']])(
    'leaves a %s click to the browser (new tab or window)',
    (mod) => {
      const onSelect = vi.fn()
      render(<Sidebar active="stories" onSelect={onSelect} />)
      const handled = click(screen.getByRole('link', { name: 'Posts' }), { [mod]: true })
      expect(onSelect).not.toHaveBeenCalled()
      expect(handled).toBe(false)
    },
  )

  it('leaves a middle click to the browser', () => {
    const onSelect = vi.fn()
    render(<Sidebar active="stories" onSelect={onSelect} />)
    const handled = click(screen.getByRole('link', { name: 'Posts' }), { button: 1 })
    expect(onSelect).not.toHaveBeenCalled()
    expect(handled).toBe(false)
  })
})
