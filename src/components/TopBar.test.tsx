// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TopBar from './TopBar.tsx'

afterEach(cleanup)

describe('TopBar', () => {
  it('shows the breadcrumb with the current tool in bold', () => {
    render(<TopBar title="Posts" onToggleSidebar={() => {}} />)
    expect(screen.getByText('Posts').tagName).toBe('B')
    expect(screen.getByText(/Media \//)).toBeTruthy()
  })

  it('toggles the sidebar from the button', async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    render(<TopBar title="Stories" onToggleSidebar={onToggle} />)
    await user.click(screen.getByRole('button', { name: 'Toggle sidebar' }))
    expect(onToggle).toHaveBeenCalledOnce()
  })
})
