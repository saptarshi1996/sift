// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { imageSlide, makeSlide } from '../test/fixtures.ts'
import ResultsPanel from './ResultsPanel.tsx'

afterEach(cleanup)

describe('ResultsPanel', () => {
  it('says not found, without a header, when there are no slides', () => {
    render(<ResultsPanel slides={[]} kindOf={() => 'thumbnail'} onSlideKind={() => {}} />)
    expect(screen.getByText(/Not found/)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Results' })).toBeNull()
  })

  it('counts the slides, singular and plural', () => {
    const { rerender } = render(<ResultsPanel slides={[makeSlide(1)]} kindOf={() => 'thumbnail'} onSlideKind={() => {}} />)
    expect(screen.getByText('1 slide')).toBeTruthy()
    rerender(<ResultsPanel slides={[makeSlide(1), makeSlide(2), imageSlide(3)]} kindOf={() => 'thumbnail'} onSlideKind={() => {}} />)
    expect(screen.getByText('3 slides')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Results' })).toBeTruthy()
  })

  it('renders one card per slide, each in the kind kindOf gives it', () => {
    const slides = [makeSlide(1), makeSlide(2)]
    const { container } = render(
      <ResultsPanel slides={slides} kindOf={(s) => (s.item === 1 ? 'video' : 'thumbnail')} onSlideKind={() => {}} />,
    )
    const cards = container.querySelectorAll('.slide')
    expect(cards).toHaveLength(2)
    expect(cards[0].querySelector('video')).toBeTruthy()
    expect(cards[1].querySelector('img')).toBeTruthy()
  })

  it('reports which slide changed kind', async () => {
    const user = userEvent.setup()
    const onSlideKind = vi.fn()
    render(<ResultsPanel slides={[makeSlide(1), makeSlide(2)]} kindOf={() => 'thumbnail'} onSlideKind={onSlideKind} />)
    await user.click(screen.getAllByRole('button', { name: 'Video' })[1])
    expect(onSlideKind).toHaveBeenCalledWith(2, 'video')
  })
})
