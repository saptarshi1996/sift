// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizeStoryUrl } from '../lib/normalize.ts'
import { TOOLS } from '../tools.ts'
import MediaTool from './MediaTool.tsx'

const writeClipboard = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>())
vi.mock('../lib/clipboard.ts', () => ({ writeClipboard }))

beforeEach(() => {
  writeClipboard.mockReset()
  writeClipboard.mockResolvedValue(true)
})
afterEach(cleanup)

const tool = (id: string) => TOOLS.find((t) => t.id === id)!
const stories = tool('stories')
const steps = stories.steps!

// ---- fixtures: made-up pages with an "items" array, like the real ones ----
const videoItem = (n: number) => ({
  video_versions: [{ url: `https://cdn.example.test/v/${n}.mp4` }],
  image_versions2: { candidates: [{ url: `https://cdn.example.test/i/${n}.jpg`, width: 640, height: 1136 }] },
})
const imageItem = (n: number) => ({
  image_versions2: { candidates: [{ url: `https://cdn.example.test/i/${n}.jpg`, width: 1080, height: 1080 }] },
})
const page = (...items: unknown[]) => `<script>{"data":{"items":${JSON.stringify(items)}}}</script>`

const globalGroup = () => screen.getByRole('group', { name: 'Show all slides as' })
const globalBtn = (name: 'Video' | 'Thumbnail') => within(globalGroup()).getByRole('button', { name })
const pressed = (el: HTMLElement) => el.getAttribute('aria-pressed') === 'true'
const slideGroup = (n: number) => screen.getByRole('group', { name: `Slide ${n} media` })
const tiles = (container: HTMLElement) =>
  [...container.querySelectorAll('.slide')].map((s) => (s.querySelector('video') ? 'video' : s.querySelector('img') ? 'thumbnail' : 'empty'))

/** Pastes a source into the page-source box and clicks Extract. */
async function extract(source: string) {
  const user = userEvent.setup()
  fireEvent.change(screen.getByLabelText('Page source'), { target: { value: source } })
  await user.click(screen.getByRole('button', { name: 'Extract' }))
  return user
}

describe('MediaTool: the page', () => {
  it('shows the title, the three panels and no results at first', () => {
    render(<MediaTool tool={stories} />)
    expect(screen.getByRole('heading', { name: 'Stories' })).toBeTruthy()
    expect(screen.getByText(steps.instruction)).toBeTruthy()
    expect(screen.getByText(steps.sourceStep)).toBeTruthy()
    expect(screen.getByText(steps.pasteStep)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Results' })).toBeNull()
    expect(screen.queryByText(/Not found/)).toBeNull()
  })

  it('uses the Posts wording and checker on the Posts page', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={tool('posts')} />)
    expect(screen.getByText(tool('posts').steps!.instruction)).toBeTruthy()
    await user.type(screen.getByLabelText(tool('posts').steps!.placeholder), 'https://example.test/not-a-post{Enter}')
    expect(screen.getByRole('alert').textContent).toBeTruthy()
  })
})

describe('MediaTool: Generate', () => {
  it('turns a username into a view-source link', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    await user.type(screen.getByLabelText(steps.placeholder), 'someuser')
    await user.click(screen.getByRole('button', { name: 'Generate' }))
    const expected = 'view-source:' + (normalizeStoryUrl('someuser') as { url: string }).url
    expect(screen.getByLabelText<HTMLInputElement>('Source link').value).toBe(expected)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('also generates on Enter', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    await user.type(screen.getByLabelText(steps.placeholder), 'someuser{Enter}')
    expect(screen.getByLabelText<HTMLInputElement>('Source link').value).toMatch(/^view-source:https:\/\//)
  })

  it('shows the error under the field, clears the old link and refocuses the field', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    const input = screen.getByLabelText<HTMLInputElement>(steps.placeholder)
    await user.type(input, 'someuser{Enter}')
    expect(screen.getByLabelText<HTMLInputElement>('Source link').value).not.toBe('')

    await user.clear(input)
    await user.type(input, 'not a user!{Enter}')
    const err = (steps.normalize('not a user!') as { error: string }).error
    expect(screen.getByRole('alert').textContent).toBe(err)
    expect(screen.getByLabelText<HTMLInputElement>('Source link').value).toBe('')
    expect(document.activeElement).toBe(input)
  })

  it('shows the empty-input error from the checker', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    await user.click(screen.getByRole('button', { name: 'Generate' }))
    expect(screen.getByRole('alert').textContent).toBe((steps.normalize('') as { error: string }).error)
  })

  it('× clears the field and its error and keeps the focus there', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    const input = screen.getByLabelText<HTMLInputElement>(steps.placeholder)
    await user.type(input, 'not a user!{Enter}')
    expect(screen.getByRole('alert')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(input.value).toBe('')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(document.activeElement).toBe(input)
  })

  it('the source link field is read-only and has no ×', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    await user.type(screen.getByLabelText(steps.placeholder), 'someuser{Enter}')
    expect(screen.getByLabelText('Source link').hasAttribute('readonly')).toBe(true)
    expect(screen.getAllByRole('button', { name: 'Clear' })).toHaveLength(1) // only the input's
  })
})

describe('MediaTool: Copy', () => {
  it('asks to generate a link first when there is none', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(screen.getByRole('alert').textContent).toBe('Nothing to copy yet. Generate a link first.')
    expect(writeClipboard).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByLabelText('Source link'))
  })

  it('copies the generated link, shows Copied, and drops the old error', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(screen.getByRole('alert')).toBeTruthy()
    await user.type(screen.getByLabelText(steps.placeholder), 'someuser{Enter}')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeClipboard).toHaveBeenCalledWith(screen.getByLabelText<HTMLInputElement>('Source link').value)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy())
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says Copy failed when the copy is refused', async () => {
    writeClipboard.mockResolvedValue(false)
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    await user.type(screen.getByLabelText(steps.placeholder), 'someuser{Enter}')
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copy failed' })).toBeTruthy())
  })
})

describe('MediaTool: Extract', () => {
  it('asks for the source when the box is empty (and whitespace counts as empty)', async () => {
    render(<MediaTool tool={stories} />)
    await extract('   ')
    expect(screen.getByRole('alert').textContent).toBe('Paste the page source first.')
    expect(screen.queryByRole('heading', { name: 'Results' })).toBeNull()
    expect(document.activeElement).toBe(screen.getByLabelText('Page source'))
  })

  it('clears the error as soon as something is typed', async () => {
    render(<MediaTool tool={stories} />)
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Extract' }))
    expect(screen.getByRole('alert')).toBeTruthy()
    await user.type(screen.getByLabelText('Page source'), 'x')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('hides earlier results when Extract is clicked on an empty box', async () => {
    render(<MediaTool tool={stories} />)
    const user = await extract(page(videoItem(1)))
    expect(screen.getByRole('heading', { name: 'Results' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    await user.click(screen.getByRole('button', { name: 'Extract' }))
    expect(screen.queryByRole('heading', { name: 'Results' })).toBeNull()
  })

  it('shows one card per slide', async () => {
    const { container } = render(<MediaTool tool={stories} />)
    await extract(page(videoItem(1), videoItem(2), imageItem(3)))
    expect(screen.getByText('3 slides')).toBeTruthy()
    expect(container.querySelectorAll('.slide')).toHaveLength(3)
  })

  it('says not found when the source has nothing to show', async () => {
    render(<MediaTool tool={stories} />)
    await extract('<html>nothing here</html>')
    expect(screen.getByText(/Not found/)).toBeTruthy()
  })

  it('× on the page source clears it and its error', async () => {
    const user = userEvent.setup()
    render(<MediaTool tool={stories} />)
    const box = screen.getByLabelText<HTMLTextAreaElement>('Page source')
    fireEvent.change(box, { target: { value: 'abc' } })
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(box.value).toBe('')
    expect(document.activeElement).toBe(box)
  })
})

describe('MediaTool: showing video or thumbnail', () => {
  it('starts every video slide on its thumbnail, with Thumbnail pressed', async () => {
    const { container } = render(<MediaTool tool={stories} />)
    expect(pressed(globalBtn('Thumbnail'))).toBe(true) // before anything is extracted
    await extract(page(videoItem(1), videoItem(2)))
    expect(tiles(container)).toEqual(['thumbnail', 'thumbnail'])
    expect(pressed(globalBtn('Thumbnail'))).toBe(true)
    expect(pressed(globalBtn('Video'))).toBe(false)
  })

  it('"Show all as Video" switches every slide at once', async () => {
    const { container } = render(<MediaTool tool={stories} />)
    const user = await extract(page(videoItem(1), videoItem(2)))
    await user.click(globalBtn('Video'))
    expect(tiles(container)).toEqual(['video', 'video'])
    expect(pressed(globalBtn('Video'))).toBe(true)
    expect(pressed(globalBtn('Thumbnail'))).toBe(false)
    await user.click(globalBtn('Thumbnail'))
    expect(tiles(container)).toEqual(['thumbnail', 'thumbnail'])
  })

  it('changing one slide alone leaves neither global button pressed', async () => {
    const { container } = render(<MediaTool tool={stories} />)
    const user = await extract(page(videoItem(1), videoItem(2)))
    await user.click(within(slideGroup(1)).getByRole('button', { name: 'Video' }))
    expect(tiles(container)).toEqual(['video', 'thumbnail'])
    expect(pressed(globalBtn('Video'))).toBe(false)
    expect(pressed(globalBtn('Thumbnail'))).toBe(false)
  })

  it('a global click replaces the per-slide choices', async () => {
    const { container } = render(<MediaTool tool={stories} />)
    const user = await extract(page(videoItem(1), videoItem(2)))
    await user.click(within(slideGroup(1)).getByRole('button', { name: 'Video' }))
    await user.click(globalBtn('Thumbnail'))
    expect(tiles(container)).toEqual(['thumbnail', 'thumbnail'])
    expect(pressed(globalBtn('Thumbnail'))).toBe(true)
  })

  it('extracting again clears the per-slide choices but keeps the global one', async () => {
    const { container } = render(<MediaTool tool={stories} />)
    const user = await extract(page(videoItem(1), videoItem(2)))
    await user.click(globalBtn('Video'))
    await user.click(within(slideGroup(1)).getByRole('button', { name: 'Thumbnail' }))
    expect(tiles(container)).toEqual(['thumbnail', 'video'])
    await user.click(screen.getByRole('button', { name: 'Extract' }))
    expect(tiles(container)).toEqual(['video', 'video'])
  })

  it('an image slide falls back to its picture, has no switcher, and does not block the global button', async () => {
    const { container } = render(<MediaTool tool={stories} />)
    const user = await extract(page(videoItem(1), imageItem(2)))
    expect(screen.queryByRole('group', { name: 'Slide 2 media' })).toBeNull()
    await user.click(globalBtn('Video'))
    expect(tiles(container)).toEqual(['video', 'thumbnail'])
    expect(pressed(globalBtn('Video'))).toBe(true) // only slides that have a video count
    expect(pressed(globalBtn('Thumbnail'))).toBe(false)
  })

  it('hides the global switcher when every slide is an image', async () => {
    render(<MediaTool tool={stories} />)
    await extract(page(imageItem(1), imageItem(2)))
    expect(screen.queryByRole('group', { name: 'Show all slides as' })).toBeNull()
  })

  it('shows the global switcher again after extracting a story with a video', async () => {
    render(<MediaTool tool={stories} />)
    const user = await extract(page(imageItem(1)))
    expect(screen.queryByRole('group', { name: 'Show all slides as' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    fireEvent.change(screen.getByLabelText('Page source'), { target: { value: page(videoItem(1)) } })
    await user.click(screen.getByRole('button', { name: 'Extract' }))
    expect(globalGroup()).toBeTruthy()
  })
})

describe('MediaTool: Sift Media (the bookmark page)', () => {
  const media = tool('sift-media')

  it('shows the instruction and a Sift It bookmark instead of the three panels', () => {
    render(<MediaTool tool={media} />)
    expect(screen.getByText(media.bookmark!.instruction)).toBeTruthy()
    expect(screen.getByText('Sift It')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Generate' })).toBeNull()
    expect(screen.queryByLabelText('Page source')).toBeNull()
  })

  it('bookmarks a javascript: link that opens this site\'s Sift Media page', () => {
    render(<MediaTool tool={media} />)
    const href = screen.getByText('Sift It').getAttribute('href')!
    expect(href.startsWith('javascript:')).toBe(true)
    expect(decodeURIComponent(href)).toContain(window.location.origin + '/sift-media')
  })

  it('does not run the bookmark when it is clicked here (it is for dragging)', () => {
    render(<MediaTool tool={media} />)
    expect(fireEvent.click(screen.getByText('Sift It'))).toBe(false)
  })

  it('is draggable', () => {
    render(<MediaTool tool={media} />)
    expect(screen.getByText('Sift It').getAttribute('draggable')).toBe('true')
  })

  it('shows what the bookmark sent, straight away', () => {
    const { container } = render(
      <MediaTool tool={media} initialData={JSON.stringify({ items: [{ carousel_media: [imageItem(1), imageItem(2)] }] })} />,
    )
    expect(screen.getByText('2 slides')).toBeTruthy()
    expect(container.querySelectorAll('.slide')).toHaveLength(2)
    expect(screen.queryByRole('group', { name: 'Show all slides as' })).toBeNull() // all images
  })

  it('shows a story sent by the bookmark with the thumbnail first', () => {
    const { container } = render(<MediaTool tool={media} initialData={JSON.stringify({ items: [videoItem(1), videoItem(2)] })} />)
    expect(tiles(container)).toEqual(['thumbnail', 'thumbnail'])
  })

  it('shows nothing when no data came with it', () => {
    render(<MediaTool tool={media} />)
    expect(screen.queryByRole('heading', { name: 'Results' })).toBeNull()
  })
})
