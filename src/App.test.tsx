// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const writeClipboard = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>())
vi.mock('./lib/clipboard.ts', () => ({ writeClipboard }))

// App.tsx reads the address once when it is first imported, so each test sets the address first
// and imports a fresh copy.
async function start(url: string, opts: { narrow?: boolean } = {}) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: Boolean(opts.narrow) && q.includes('800'), media: q }))
  history.replaceState(null, '', url)
  vi.resetModules()
  const { default: App } = await import('./App.tsx')
  const view = render(<App />)
  return { ...view, user: userEvent.setup() }
}

const b64 = (o: unknown) => encodeURIComponent(btoa(JSON.stringify(o)))
const img = (n: number) => ({ image_versions2: { candidates: [{ url: `https://cdn.example.test/i/${n}.jpg`, width: 1080, height: 1080 }] } })
const vid = (n: number) => ({ video_versions: [{ url: `https://cdn.example.test/v/${n}.mp4` }], ...img(n) })

beforeEach(() => writeClipboard.mockResolvedValue(true))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const heading = () => screen.getByRole('heading', { level: 1 }).textContent
const link = (name: string) => screen.getByRole('link', { name })

describe('App: which page opens', () => {
  it('opens Stories at the site root and rewrites the address', async () => {
    await start('/')
    expect(heading()).toBe('Stories')
    expect(location.pathname).toBe('/stories')
  })

  it('sends an unknown path to Stories', async () => {
    await start('/nope/else')
    expect(heading()).toBe('Stories')
    expect(location.pathname).toBe('/stories')
  })

  it.each([
    ['/posts', 'Posts'],
    ['/sift-media', 'Sift Media'],
    ['/stories', 'Stories'],
  ])('opens %s on its own page', async (path, title) => {
    await start(path)
    expect(heading()).toBe(title)
    expect(location.pathname).toBe(path)
  })

  it('keeps the query string when it rewrites the address', async () => {
    await start('/posts?v=2')
    expect(location.pathname + location.search).toBe('/posts?v=2')
  })

  it('shows the current page in the breadcrumb and marks it in the sidebar', async () => {
    await start('/posts')
    expect(screen.getByText('Posts', { selector: 'b' })).toBeTruthy()
    expect(link('Posts').getAttribute('aria-current')).toBe('page')
    expect(link('Stories').hasAttribute('aria-current')).toBe(false)
  })
})

describe('App: what the bookmark sent', () => {
  it('opens Sift Media with the post, clears the fragment and fixes the address', async () => {
    await start(`/#post=${b64({ items: [{ carousel_media: [img(1), img(2)] }] })}`)
    expect(heading()).toBe('Sift Media')
    expect(screen.getByText('2 slides')).toBeTruthy()
    expect(location.pathname).toBe('/sift-media')
    expect(location.hash).toBe('')
  })

  it('opens Sift Media with a story, whatever path the bookmark opened', async () => {
    const { container } = await start(`/stories#story=${b64({ items: [vid(1), vid(2), vid(3)] })}`)
    expect(heading()).toBe('Sift Media')
    expect(screen.getByText('3 slides')).toBeTruthy()
    expect(container.querySelectorAll('.slide')).toHaveLength(3)
    expect(location.pathname).toBe('/sift-media')
  })

  it('shows the data on Sift Media only, not on the other pages', async () => {
    const { user } = await start(`/#post=${b64({ items: [{ carousel_media: [img(1)] }] })}`)
    // every page stays mounted, so ask whether the count sits on a page that is showing
    const shown = () => screen.queryAllByText('1 slide').filter((el) => !el.closest('[hidden]'))
    expect(shown()).toHaveLength(1)
    await user.click(link('Stories'))
    expect(shown()).toHaveLength(0)
    await user.click(link('Sift Media'))
    expect(shown()).toHaveLength(1)
  })

  it('ignores a fragment it cannot read and opens the page in the address', async () => {
    await start('/posts#post=%%%')
    expect(heading()).toBe('Posts')
    expect(location.pathname).toBe('/posts')
  })
})

describe('App: moving between pages', () => {
  it('a sidebar click changes the page and the address without reloading', async () => {
    const { user } = await start('/stories')
    await user.click(link('Posts'))
    expect(heading()).toBe('Posts')
    expect(location.pathname).toBe('/posts')
    expect(screen.getByText('Posts', { selector: 'b' })).toBeTruthy()
  })

  it('clicking the page you are on adds nothing to the history', async () => {
    const { user } = await start('/stories')
    const before = history.length
    await user.click(link('Stories'))
    expect(history.length).toBe(before)
  })

  it('a click that adds a history entry on a real change', async () => {
    const { user } = await start('/stories')
    const before = history.length
    await user.click(link('Posts'))
    expect(history.length).toBe(before + 1)
  })

  it('follows back and forward', async () => {
    const { user } = await start('/stories')
    await user.click(link('Posts'))
    act(() => {
      history.replaceState(null, '', '/sift-media')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(heading()).toBe('Sift Media')
    act(() => {
      history.replaceState(null, '', '/somewhere-unknown')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(heading()).toBe('Stories') // an unknown address means the first page
  })

  it('stops listening for back and forward when it goes away', async () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = await start('/stories')
    unmount()
    expect(remove).toHaveBeenCalledWith('popstate', expect.any(Function))
    remove.mockRestore()
  })

  it('keeps what you typed on a page while you look at another one', async () => {
    const { user } = await start('/stories')
    const input = screen.getByLabelText<HTMLInputElement>('Username, profile link or story link')
    await user.type(input, 'someuser{Enter}')
    await user.click(link('Posts'))
    expect(input.closest('[hidden]')).not.toBeNull() // still there, just hidden
    await user.click(link('Stories'))
    expect(input.closest('[hidden]')).toBeNull()
    expect(input.value).toBe('someuser')
    const page = input.closest('main > div') as HTMLElement
    expect(within(page).getByLabelText<HTMLInputElement>('Source link').value).toMatch(/^view-source:/)
  })

  it('shows only the current page', async () => {
    const { container, user } = await start('/stories')
    const visible = () => [...container.querySelectorAll('main > div')].map((d) => !d.hasAttribute('hidden'))
    expect(visible()).toEqual([true, false, false])
    await user.click(link('Sift Media'))
    expect(visible()).toEqual([false, false, true])
  })
})

describe('App: the sidebar', () => {
  it('starts open on a wide screen and the toggle collapses and reopens it', async () => {
    const { container, user } = await start('/stories')
    const app = container.querySelector('.app')!
    expect(app.classList.contains('collapsed')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    expect(app.classList.contains('collapsed')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    expect(app.classList.contains('collapsed')).toBe(false)
  })

  it('starts collapsed on a narrow screen', async () => {
    const { container } = await start('/stories', { narrow: true })
    expect(container.querySelector('.app')!.classList.contains('collapsed')).toBe(true)
  })

  it('lists the three pages under Media', async () => {
    const { container } = await start('/stories')
    const nav = within(container.querySelector('nav')!)
    expect(nav.getAllByRole('link').map((a) => a.textContent)).toEqual(['Stories', 'Posts', 'Sift Media'])
    expect(nav.getByText('Media')).toBeTruthy()
  })

  it('a modified click on a link is left to the browser', async () => {
    await start('/stories')
    let handled = true
    const last = (e: Event) => {
      handled = e.defaultPrevented
      e.preventDefault()
    }
    document.addEventListener('click', last)
    fireEvent.click(link('Posts'), { metaKey: true })
    document.removeEventListener('click', last)
    expect(handled).toBe(false)
    expect(heading()).toBe('Stories')
  })
})
