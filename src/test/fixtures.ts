import type { Slide } from '../types.ts'

/** A slide with sensible made-up defaults; pass only what a test cares about. */
export function makeSlide(item: number, over: Partial<Slide> = {}): Slide {
  return {
    item,
    type: 'video',
    video: { url: `https://cdn.example.test/v/${item}.mp4`, res: 720 },
    thumbnail: { url: `https://cdn.example.test/i/${item}.jpg`, width: 640, height: 1136 },
    ...over,
  }
}

/** An image-only slide (no video). */
export function imageSlide(item: number, width = 1080, height = 1080): Slide {
  return makeSlide(item, {
    type: 'image',
    video: null,
    thumbnail: { url: `https://cdn.example.test/i/${item}.jpg`, width, height },
  })
}
