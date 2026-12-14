// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { imageSlide, makeSlide } from '../test/fixtures.ts'
import SlideCard from './SlideCard.tsx'

afterEach(cleanup)

describe('SlideCard', () => {
  it('shows the slide number and the total', () => {
    render(<SlideCard slide={makeSlide(2)} total={5} kind="thumbnail" onKind={() => {}} />)
    expect(screen.getByText(/Slide 2/)).toBeTruthy()
    expect(screen.getByText('of 5')).toBeTruthy()
  })

  it('has a Video | Thumbnail switcher for a video slide, pressed on the current kind', () => {
    render(<SlideCard slide={makeSlide(1)} total={1} kind="video" onKind={() => {}} />)
    expect(screen.getByRole('group', { name: 'Slide 1 media' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Video' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Thumbnail' }).getAttribute('aria-pressed')).toBe('false')
  })

  it('has no switcher for an image slide (nothing to switch)', () => {
    render(<SlideCard slide={imageSlide(1)} total={1} kind="thumbnail" onKind={() => {}} />)
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('disables Thumbnail, with a reason, when the slide has no picture', () => {
    render(<SlideCard slide={makeSlide(1, { thumbnail: null })} total={1} kind="video" onKind={() => {}} />)
    const t = screen.getByRole('button', { name: 'Thumbnail' }) as HTMLButtonElement
    expect(t.disabled).toBe(true)
    expect(t.title).toBe('Not available for this slide')
  })

  it('reports the kind picked in the switcher', async () => {
    const user = userEvent.setup()
    const onKind = vi.fn()
    render(<SlideCard slide={makeSlide(1)} total={1} kind="thumbnail" onKind={onKind} />)
    await user.click(screen.getByRole('button', { name: 'Video' }))
    expect(onKind).toHaveBeenCalledWith('video')
  })

  it('shows the picture for the thumbnail kind and the player for the video kind', () => {
    const { container, rerender } = render(<SlideCard slide={makeSlide(1)} total={1} kind="thumbnail" onKind={() => {}} />)
    expect(container.querySelector('img')).toBeTruthy()
    expect(container.querySelector('video')).toBeNull()
    rerender(<SlideCard slide={makeSlide(1)} total={1} kind="video" onKind={() => {}} />)
    expect(container.querySelector('video')).toBeTruthy()
    expect(container.querySelector('img')).toBeNull()
  })
})
