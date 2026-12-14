// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClearableInput, ClearableTextArea } from './ClearableFields.tsx'

afterEach(cleanup)

describe('ClearableInput', () => {
  it('shows the × button only while there is text', () => {
    const { rerender } = render(
      <ClearableInput value="" onChange={() => {}} onClear={() => {}} placeholder="p" ariaLabel="Name" />,
    )
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
    rerender(<ClearableInput value="abc" onChange={() => {}} onClear={() => {}} placeholder="p" ariaLabel="Name" />)
    expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy()
  })

  it('has no × button when there is no onClear (a read-only field)', () => {
    render(<ClearableInput value="abc" readOnly placeholder="p" ariaLabel="Link" />)
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
    expect(screen.getByLabelText('Link').hasAttribute('readonly')).toBe(true)
  })

  it('reports typed text and clears through onClear', async () => {
    const user = userEvent.setup()
    const onClear = vi.fn()
    function Host() {
      const [v, setV] = useState('')
      return <ClearableInput value={v} onChange={setV} onClear={() => (onClear(), setV(''))} placeholder="p" ariaLabel="Name" />
    }
    render(<Host />)
    const input = screen.getByLabelText<HTMLInputElement>('Name')
    await user.type(input, 'hello')
    expect(input.value).toBe('hello')
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onClear).toHaveBeenCalledOnce()
    expect(input.value).toBe('')
  })

  it('passes key presses on, shows the placeholder and the mono style', async () => {
    const user = userEvent.setup()
    const onKeyDown = vi.fn()
    render(<ClearableInput value="" onChange={() => {}} onKeyDown={onKeyDown} mono placeholder="Type here" ariaLabel="Name" />)
    const input = screen.getByPlaceholderText('Type here')
    expect(input.className).toBe('mono')
    await user.type(input, '{Enter}')
    expect(onKeyDown).toHaveBeenCalled()
    expect(onKeyDown.mock.calls[0][0].key).toBe('Enter')
  })
})

describe('ClearableTextArea', () => {
  it('reports typed text and clears through onClear', async () => {
    const user = userEvent.setup()
    function Host() {
      const [v, setV] = useState('')
      return <ClearableTextArea value={v} onChange={setV} onClear={() => setV('')} placeholder="p" ariaLabel="Source" />
    }
    render(<Host />)
    const box = screen.getByLabelText<HTMLTextAreaElement>('Source')
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
    await user.type(box, 'abc')
    expect(box.value).toBe('abc')
    await user.click(screen.getByRole('button', { name: 'Clear' }))
    expect(box.value).toBe('')
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
  })
})
