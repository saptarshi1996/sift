// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCopy } from './useCopy.ts'

const writeClipboard = vi.hoisted(() => vi.fn<(text: string) => Promise<boolean>>())
vi.mock('../lib/clipboard.ts', () => ({ writeClipboard }))

beforeEach(() => {
  vi.useFakeTimers()
  writeClipboard.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('useCopy', () => {
  it('starts idle', () => {
    const { result } = renderHook(() => useCopy())
    expect(result.current.state).toBe('idle')
  })

  it('reports done after a successful copy, then goes back to idle', async () => {
    writeClipboard.mockResolvedValue(true)
    const { result } = renderHook(() => useCopy(1000))

    await act(async () => {
      await result.current.copy('hello')
    })
    expect(writeClipboard).toHaveBeenCalledWith('hello')
    expect(result.current.state).toBe('done')

    act(() => void vi.advanceTimersByTime(999))
    expect(result.current.state).toBe('done')
    act(() => void vi.advanceTimersByTime(1))
    expect(result.current.state).toBe('idle')
  })

  it('reports fail when the copy is refused', async () => {
    writeClipboard.mockResolvedValue(false)
    const { result } = renderHook(() => useCopy())

    await act(async () => {
      await result.current.copy('x')
    })
    expect(result.current.state).toBe('fail')
    act(() => void vi.advanceTimersByTime(1500))
    expect(result.current.state).toBe('idle')
  })

  it('restarts the reset timer when copying again', async () => {
    writeClipboard.mockResolvedValue(true)
    const { result } = renderHook(() => useCopy(1000))

    await act(async () => {
      await result.current.copy('a')
    })
    act(() => void vi.advanceTimersByTime(800))
    await act(async () => {
      await result.current.copy('b')
    })
    act(() => void vi.advanceTimersByTime(800))
    expect(result.current.state).toBe('done') // 800ms since the second copy, not 1000
    act(() => void vi.advanceTimersByTime(200))
    expect(result.current.state).toBe('idle')
  })

  it('does not update after it is unmounted', async () => {
    writeClipboard.mockResolvedValue(true)
    const { result, unmount } = renderHook(() => useCopy(1000))
    await act(async () => {
      await result.current.copy('a')
    })
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
