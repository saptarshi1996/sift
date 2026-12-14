// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { imageSlide, makeSlide } from '../test/fixtures.ts'
import SlideMedia from './SlideMedia.tsx'

const writeClipboard = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>())
vi.mock('../lib/clipboard.ts', () => ({ writeClipboard }))

const play = vi.fn(() => Promise.resolve())
beforeEach(() => {
  writeClipboard.mockReset()
  writeClipboard.mockResolvedValue(true)
  play.mockClear()
  // jsdom doesn't implement media playback
  HTMLMediaElement.prototype.play = play
})
afterEach(cleanup)

const chip = (c: HTMLElement) => c.querySelector('.chip')?.textContent

describe('SlideMedia: video', () => {
  it('shows the video without controls, with a play button, and the resolution chip', () => {
    const { container } = render(<SlideMedia slide={makeSlide(1)} kind="video" />)
    const v = container.querySelector('video')!
    expect(v.getAttribute('src')).toBe('https://cdn.example.test/v/1.mp4')
    expect(v.controls).toBe(false)
    expect(screen.getByRole('button', { name: 'Play video' })).toBeTruthy()
    expect(chip(container)).toBe('Video · 720p')
    expect(container.querySelector('.chip')?.className).toContain('video')
  })

  it('leaves the resolution off when it is unknown, and marks a silent video', () => {
    const noRes = render(<SlideMedia slide={makeSlide(1, { video: { url: 'https://cdn.example.test/a.mp4', res: 0 } })} kind="video" />)
    expect(chip(noRes.container)).toBe('Video')
    cleanup()
    const silent = render(
      <SlideMedia slide={makeSlide(1, { video: { url: 'https://cdn.example.test/a.mp4', res: 1080, silent: true } })} kind="video" />,
    )
    expect(chip(silent.container)).toBe('Video · 1080p · no sound')
  })

  it('plays on the play button, then shows native controls and hides the button', async () => {
    const user = userEvent.setup()
    const { container } = render(<SlideMedia slide={makeSlide(1)} kind="video" />)
    await user.click(screen.getByRole('button', { name: 'Play video' }))
    expect(play).toHaveBeenCalledOnce()
    expect(container.querySelector('video')!.controls).toBe(true)
    expect(screen.queryByRole('button', { name: 'Play video' })).toBeNull()
  })

  it('still shows controls when play() is refused', async () => {
    play.mockImplementationOnce(() => Promise.reject(new Error('blocked')))
    const user = userEvent.setup()
    const { container } = render(<SlideMedia slide={makeSlide(1)} kind="video" />)
    await user.click(screen.getByRole('button', { name: 'Play video' }))
    expect(container.querySelector('video')!.controls).toBe(true)
  })

  it('shows a message pointing at the open icon when the video cannot play', () => {
    const { container } = render(<SlideMedia slide={makeSlide(1)} kind="video" />)
    fireEvent.error(container.querySelector('video')!)
    expect(screen.getByText(/can't play this video here/)).toBeTruthy()
    expect(container.querySelector('video')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Play video' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open in new tab' })).toBeTruthy() // the open icon is still there
  })
})

describe('SlideMedia: pictures', () => {
  it('shows a thumbnail of a video slide with its size', () => {
    const { container } = render(<SlideMedia slide={makeSlide(2)} kind="thumbnail" />)
    const img = screen.getByRole('img', { name: 'Slide 2 thumbnail' })
    expect(img.getAttribute('src')).toBe('https://cdn.example.test/i/2.jpg')
    expect(img.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(chip(container)).toBe('Thumbnail · 640×1136')
    expect(container.querySelector('.chip')?.className).toContain('image')
  })

  it('calls a slide without video an image, and leaves the size off when unknown', () => {
    const a = render(<SlideMedia slide={imageSlide(3, 1080, 1080)} kind="thumbnail" />)
    expect(chip(a.container)).toBe('Image · 1080×1080')
    expect(screen.getByRole('img', { name: 'Slide 3 image' })).toBeTruthy()
    cleanup()
    const b = render(<SlideMedia slide={makeSlide(3, { video: null, thumbnail: { url: 'https://cdn.example.test/x.jpg' } })} kind="thumbnail" />)
    expect(chip(b.container)).toBe('Image')
  })

  it('says so when the slide has no video or no picture', () => {
    const noVideo = render(<SlideMedia slide={imageSlide(1)} kind="video" />)
    expect(noVideo.container.textContent).toBe('No video in this slide')
    cleanup()
    const noThumb = render(<SlideMedia slide={makeSlide(1, { thumbnail: null })} kind="thumbnail" />)
    expect(noThumb.container.textContent).toBe('No picture for this slide')
  })
})

describe('SlideMedia: copy and open', () => {
  it('opens the shown file in a new tab without a referrer', () => {
    render(<SlideMedia slide={makeSlide(1)} kind="video" />)
    const a = screen.getByRole('link', { name: 'Open in new tab' })
    expect(a.getAttribute('href')).toBe('https://cdn.example.test/v/1.mp4')
    expect(a.getAttribute('target')).toBe('_blank')
    expect(a.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('copies the link of what is shown (the picture, not the video, in thumbnail view)', async () => {
    const user = userEvent.setup()
    render(<SlideMedia slide={makeSlide(1)} kind="thumbnail" />)
    await user.click(screen.getByRole('button', { name: 'Copy link' }))
    expect(writeClipboard).toHaveBeenCalledWith('https://cdn.example.test/i/1.jpg')
  })

  it('shows "Copied" after a copy and "Couldn\'t copy" after a refusal', async () => {
    const user = userEvent.setup()
    render(<SlideMedia slide={makeSlide(1)} kind="video" />)
    const btn = screen.getByRole('button', { name: 'Copy link' })
    expect(btn.getAttribute('data-tip')).toBe('Copy link')
    await user.click(btn)
    await waitFor(() => expect(btn.getAttribute('data-tip')).toBe('Copied'))
    expect(btn.className).toContain('done')

    cleanup()
    writeClipboard.mockResolvedValue(false)
    render(<SlideMedia slide={makeSlide(1)} kind="video" />)
    const btn2 = screen.getByRole('button', { name: 'Copy link' })
    await user.click(btn2)
    await waitFor(() => expect(btn2.getAttribute('data-tip')).toBe("Couldn't copy"))
    expect(btn2.className).toContain('fail')
  })
})
