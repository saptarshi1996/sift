// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SegToggle from './SegToggle.tsx'

afterEach(cleanup)

const items = [
  { kind: 'video' as const, label: 'Video', pressed: true },
  { kind: 'thumbnail' as const, label: 'Thumbnail', pressed: false, disabled: true, title: 'Not available' },
]

describe('SegToggle', () => {
  it('is a labelled group with one button per item', () => {
    render(<SegToggle items={items} onPick={() => {}} ariaLabel="Show as" />)
    expect(screen.getByRole('group', { name: 'Show as' })).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })

  it('shows each button\'s own pressed state, disabled state and title', () => {
    render(<SegToggle items={items} onPick={() => {}} ariaLabel="Show as" />)
    const video = screen.getByRole('button', { name: 'Video' })
    const thumb = screen.getByRole('button', { name: 'Thumbnail' })
    expect(video.getAttribute('aria-pressed')).toBe('true')
    expect(thumb.getAttribute('aria-pressed')).toBe('false')
    expect((thumb as HTMLButtonElement).disabled).toBe(true)
    expect(thumb.getAttribute('title')).toBe('Not available')
  })

  it('calls onPick with the kind of the clicked button', async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    render(
      <SegToggle
        ariaLabel="Show as"
        onPick={onPick}
        items={[
          { kind: 'video', label: 'Video', pressed: false },
          { kind: 'thumbnail', label: 'Thumbnail', pressed: true },
        ]}
      />,
    )
    await user.click(screen.getByRole('button', { name: 'Video' }))
    expect(onPick).toHaveBeenCalledWith('video')
  })

  it('does not call onPick for a disabled button', async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    render(<SegToggle items={items} onPick={onPick} ariaLabel="Show as" />)
    await user.click(screen.getByRole('button', { name: 'Thumbnail' }))
    expect(onPick).not.toHaveBeenCalled()
  })
})
