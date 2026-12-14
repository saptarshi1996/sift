import { describe, expect, it } from 'vitest'
import { extractMedia, extractPost } from './extract.ts'
import { decodeHandoff } from './handoff.ts'
import { buildBookmarklet } from './snippet.ts'

// Fixtures use made-up hosts. The page model mirrors what the bookmarklet reads: JSON <script> tags.
const SIFT = 'https://sift.example.test/app/'
const cdn = (name: string, stp = '') => `https://cdn.example.test/i/${name}.jpg${stp ? `?stp=${stp}` : ''}`
const logoutImage = (name: string, w: number, h: number) => ({
  original_width: w,
  original_height: h,
  // Logged-out shape: candidates have only a url; the first is the original size.
  image_versions2: {
    candidates: [{ url: cdn(name) }, { url: cdn(name, 's1080x1080') }, { url: cdn(name, 's640x640') }],
  },
})

type Script = { type: string; text: string }
type FakeImage = { alt: string; src: string; naturalWidth: number; naturalHeight: number }
const json = (text: string): Script => ({ type: 'application/json', text })
/** A page's HTML as the server sends it: the JSON scripts a fetch of the page would return. */
const html = (...scripts: Script[]) =>
  scripts.map((s) => `<script type="${s.type}">${s.text}</script>`).join('\n')

interface Result {
  /** Every url Sift was opened with (directly, or by pointing the opened window at it). */
  opened: string[]
  alerts: string[]
  /** How many times the page was fetched again, and how many windows were opened blank and closed. */
  fetches: number
  closed: number
  /** The headers of the last fetch. */
  accept?: string
}

/**
 * Runs the bookmarklet the way the browser would, against a fake page: `scripts` is what the live
 * page holds, `fetched` is the HTML a fetch of the page returns (or an Error to make it fail).
 */
async function run(
  path: string,
  scripts: Script[],
  fetched: string | Error = new Error('offline'),
  images: FakeImage[] = [],
): Promise<Result> {
  const result: Result = { opened: [], alerts: [], fetches: 0, closed: 0 }
  const href = buildBookmarklet(SIFT)
  expect(href.startsWith('javascript:')).toBe(true)
  const code = decodeURIComponent(href.slice('javascript:'.length)) // the browser decodes it first
  const window = {
    open: (url?: string) => {
      if (url) {
        result.opened.push(url)
        return null
      }
      return {
        location: {
          set href(v: string) {
            result.opened.push(v)
          },
        },
        close: () => result.closed++,
      }
    },
  }
  const fakeFetch = (_url: string, init?: { headers?: { Accept?: string } }) => {
    result.fetches++
    result.accept = init?.headers?.Accept
    return fetched instanceof Error
      ? Promise.reject(fetched)
      : Promise.resolve({
          status: 200,
          redirected: false,
          url: `https://page.example.test${path}`,
          text: () => Promise.resolve(fetched),
        })
  }
  class FakeParser {
    parseFromString(text: string) {
      const scripts = [...text.matchAll(/<script type="([^"]*)">([\s\S]*?)<\/script>/g)].map((m) => ({
        type: m[1],
        textContent: m[2],
      }))
      return { scripts }
    }
  }
  new Function('location', 'document', 'alert', 'window', 'btoa', 'fetch', 'DOMParser', code)(
    { pathname: path, href: `https://page.example.test${path}` },
    {
      scripts: scripts.map((s) => ({ type: s.type, textContent: s.text })),
      images: images.map((i) => ({ ...i, currentSrc: i.src })),
    },
    (s: string) => result.alerts.push(s),
    window,
    (s: string) => globalThis.btoa(s),
    fakeFetch,
    FakeParser,
  )
  await new Promise((r) => setTimeout(r, 0)) // let the fetch chain finish
  return result
}

/** The message of each alert, without the diagnostic lines a failure adds below it. */
const messages = (alerts: string[]) => alerts.map((a) => a.split('\n')[0])

/** What Sift would read from the opened tab. */
const received = (opened: string[]) => {
  expect(opened).toHaveLength(1)
  expect(opened[0].startsWith(`${SIFT}#`)).toBe(true)
  const h = decodeHandoff(opened[0].slice(SIFT.length))
  expect(h).not.toBeNull()
  return h!
}
/** The post slides Sift would show for a post page. */
const postSlides = (opened: string[]) => {
  const h = received(opened)
  expect(h.kind).toBe('post')
  return extractPost(h.data)
}

const wrap = (media: unknown, extra: unknown = {}) =>
  JSON.stringify({ require: [{ data: { gated: { if_not_gated_logged_out: media }, ...(extra as object) } }] })

describe('buildBookmarklet', () => {
  it('has no literal percent sign (the browser decodes the URL before running it)', () => {
    expect(decodeURIComponent(buildBookmarklet(SIFT).slice('javascript:'.length))).not.toContain('%')
  })

  it('opens Sift with every carousel item at its original size, readable by extractPost', async () => {
    const post = {
      code: 'Cabc123',
      media_type: 8,
      carousel_media: [logoutImage('a', 1440, 1440), logoutImage('b', 1440, 1440), logoutImage('c', 1242, 1242)],
    }
    const { opened, alerts, fetches } = await run('/someuser/p/Cabc123/', [json(wrap(post))])
    expect(alerts).toEqual([])
    expect(fetches).toBe(0) // the live page had the data, no second request
    const slides = postSlides(opened)
    expect(slides.map((s) => s.thumbnail?.url)).toEqual([cdn('a'), cdn('b'), cdn('c')])
    expect(slides.map((s) => [s.thumbnail?.width, s.thumbnail?.height])).toEqual([[1440, 1440], [1440, 1440], [1242, 1242]])
    expect(slides.every((s) => s.type === 'image')).toBe(true)
  })

  it('handles a single post with no carousel', async () => {
    const post = { code: 'Cone', ...logoutImage('solo', 1080, 1350) }
    const { opened } = await run('/p/Cone/', [json(wrap(post))])
    const slides = postSlides(opened)
    expect(slides).toHaveLength(1)
    expect(slides[0].thumbnail).toMatchObject({ url: cdn('solo'), width: 1080, height: 1350 })
  })

  it('keeps video urls so the best one can be picked', async () => {
    const post = {
      code: 'Creel',
      video_versions: [{ url: 'https://cdn.example.test/v/one.mp4', type: 101 }],
      ...logoutImage('cover', 720, 1280),
    }
    const { opened } = await run('/reel/Creel/', [json(wrap(post))])
    const [slide] = postSlides(opened)
    expect(slide.type).toBe('video')
    expect(slide.video?.url).toBe('https://cdn.example.test/v/one.mp4')
  })

  it('uses the largest candidate when candidates carry sizes', async () => {
    const post = {
      code: 'Csized',
      image_versions2: {
        candidates: [
          { url: cdn('small'), width: 320, height: 320 },
          { url: cdn('big'), width: 1080, height: 1350 },
          { url: cdn('square'), width: 1080, height: 1080 },
        ],
      },
    }
    const { opened } = await run('/p/Csized/', [json(wrap(post))])
    expect(postSlides(opened)[0].thumbnail).toMatchObject({ url: cdn('big'), width: 1080, height: 1350 })
  })

  it('picks the post named in the URL, not another post on the page', async () => {
    const other = { code: 'Cother', ...logoutImage('other', 640, 640) }
    const mine = { code: 'Cmine', ...logoutImage('mine', 1080, 1080) }
    const { opened } = await run('/p/Cmine/', [json(wrap(other, { related: mine }))])
    expect(postSlides(opened)[0].thumbnail?.url).toBe(cdn('mine'))
  })

  it('skips scripts that are not JSON or do not mention the post', async () => {
    const post = { code: 'Cabc', ...logoutImage('x', 1000, 1000) }
    const { opened } = await run('/p/Cabc/', [
      { type: 'text/javascript', text: 'Cabc' },
      json('{not json Cabc'),
      json('{"other":1}'),
      json(wrap(post)),
    ])
    expect(postSlides(opened)).toHaveLength(1)
  })

  it('alerts and opens nothing, without fetching, when the page is not a post or story', async () => {
    const { opened, alerts, fetches, closed } = await run('/someuser/', [])
    expect(opened).toEqual([])
    expect(alerts).toEqual(['Open a post or story page first.'])
    expect(fetches).toBe(0)
    expect(closed).toBe(0)
  })
})

describe('story pages', () => {
  const videoUrl = (name: string, res: number) =>
    `https://cdn.example.test/v/${name}.mp4?efg=${encodeURIComponent(btoa(JSON.stringify({ vencode_tag: `xpv.STORY.C3.${res}.dash` })))}`
  const story = (name: string, res?: number) => ({
    original_width: 720,
    original_height: 1280,
    ...(res ? { video_versions: [{ url: videoUrl(name, 480) }, { url: videoUrl(name, res) }, { url: videoUrl(name, 480) }] } : {}),
    image_versions2: {
      candidates: [
        { url: cdn(`${name}-big`), width: 640, height: 1136 },
        { url: cdn(`${name}-small`), width: 320, height: 568 },
        { url: cdn(`${name}-square`), width: 640, height: 640 },
      ],
    },
  })
  const reelsOf = (user: unknown, ...items: unknown[]) =>
    JSON.stringify({ require: [{ data: { xdt_api__v1__feed__reels_media: { reels_media: [{ id: '1', user, items }] } } }] })
  const reels = (...items: unknown[]) => reelsOf({ username: 'someuser' }, ...items)
  const fromStory = async (items: unknown[], path = '/stories/someuser/123/') => {
    const { opened, alerts } = await run(path, [json(reels(...items))])
    return { alerts, h: received(opened) }
  }

  it('sends every story slide, tagged as a story, readable by extractMedia', async () => {
    const { alerts, h } = await fromStory([story('a', 720), story('b')])
    expect(alerts).toEqual([])
    expect(h.kind).toBe('story')
    const slides = extractMedia(h.data)
    expect(slides.map((s) => s.type)).toEqual(['video', 'image'])
    expect(slides[0].video).toMatchObject({ url: videoUrl('a', 720), res: 720 }) // best of the three video entries
    expect(slides[0].thumbnail).toMatchObject({ url: cdn('a-big'), width: 640, height: 1136 })
    expect(slides[1].thumbnail?.url).toBe(cdn('b-big'))
  })

  describe('highlight pages (the data sits under a connection key, identified by the id in the address)', () => {
    const highlightOf = (id: string, ...items: unknown[]) => ({
      id: `highlight:${id}`,
      reel_type: 'highlight_reel',
      user: { username: 'someuser' },
      title: 'Cook',
      items,
    })
    const connection = (...nodes: unknown[]) =>
      JSON.stringify({
        require: [{ data: { xdt_api__v1__feed__reels_media__connection: { edges: nodes.map((node) => ({ node })) } } }],
      })
    const runHighlight = (path: string, text: string, fetched?: string | Error) => run(path, [json(text)], fetched)

    it('sends every slide of the highlight, tagged as a story, readable by extractMedia', async () => {
      const text = connection(highlightOf('18000', story('a', 720), story('b'), story('c', 720)))
      const { opened, alerts } = await runHighlight('/stories/highlights/18000/', text)
      expect(alerts).toEqual([])
      const h = received(opened)
      expect(h.kind).toBe('story')
      const slides = extractMedia(h.data)
      expect(slides.map((x) => x.type)).toEqual(['video', 'image', 'video'])
      expect(slides[0].video).toMatchObject({ url: videoUrl('a', 720), res: 720 })
      expect(slides[0].thumbnail).toMatchObject({ url: cdn('a-big'), width: 640, height: 1136 })
    })

    it('picks the highlight named in the address when the page lists several', async () => {
      const text = connection(highlightOf('111', story('one')), highlightOf('222', story('two'), story('three')))
      const { opened } = await runHighlight('/stories/highlights/222/', text)
      expect(extractMedia(received(opened).data).map((x) => x.thumbnail?.url)).toEqual([cdn('two-big'), cdn('three-big')])
    })

    it('refuses a highlight the address does not name (the page was opened by clicking inside the app)', async () => {
      const { opened, alerts, closed } = await runHighlight('/stories/highlights/999/', connection(highlightOf('111', story('x'))))
      expect(opened).toEqual([])
      expect(messages(alerts)).toEqual(['Story data not found. Reload the story page and try again.'])
      expect(closed).toBe(1)
    })

    it('does not accept a user story as the highlight', async () => {
      const { opened } = await run('/stories/highlights/18000/', [json(reels(story('a', 720)))])
      expect(opened).toEqual([])
    })

    it('does not check the username (the id in the address is what identifies it)', async () => {
      const node = { ...highlightOf('18000', story('a', 720)), user: { username: 'someoneelse' } }
      expect((await runHighlight('/stories/highlights/18000/', connection(node))).opened).toHaveLength(1)
    })

    it('fetches the page again when the live page holds a different highlight', async () => {
      const { opened, alerts, fetches } = await runHighlight(
        '/stories/highlights/222/',
        connection(highlightOf('111', story('stale'))),
        html(json(connection(highlightOf('222', story('fresh'))))),
      )
      expect(alerts).toEqual([])
      expect(fetches).toBe(1)
      expect(extractMedia(received(opened).data)[0].thumbnail?.url).toBe(cdn('fresh-big'))
    })

    it('handles a long highlight (dozens of slides)', async () => {
      const items = Array.from({ length: 33 }, (_, i) => story(`s${i}`, i % 3 === 0 ? 720 : undefined))
      const { opened } = await runHighlight('/stories/highlights/18000/', connection(highlightOf('18000', ...items)))
      expect(extractMedia(received(opened).data)).toHaveLength(33)
    })

    it('alerts when the address has no highlight id', async () => {
      const { opened, alerts } = await runHighlight('/stories/highlights/', connection(highlightOf('18000', story('a'))))
      expect(opened).toEqual([])
      expect(messages(alerts)).toEqual(['Story data not found. Reload the story page and try again.'])
    })
  })

  describe('story pages of the other shape (video and photo objects, no reel)', () => {
    const page = (...nodes: unknown[]) => JSON.stringify({ data: { bucket: { id: '555', nodes } } })
    const vid = (id: string) => ({
      id,
      __typename: 'Video',
      playable_url: `https://cdn.example.test/v/${id}-sd.mp4`,
      playable_url_quality_hd: `https://cdn.example.test/v/${id}-hd.mp4`,
      previewImage: { uri: cdn(`${id}-cover`) },
      image: { width: 1080, height: 1920 },
    })
    const photo = (id: string) => ({ id, __typename: 'Photo', image: { uri: cdn(id), width: 960, height: 1280 } })

    it('sends videos (HD first) and photos as slides readable by extractMedia', async () => {
      const { opened, alerts } = await run('/stories/555/9/', [json(page(vid('a'), photo('b'), vid('a')))])
      expect(alerts).toEqual([])
      const slides = extractMedia(received(opened).data)
      expect(slides.map((s) => s.type)).toEqual(['video', 'image'])
      expect(slides[0].video?.url).toBe('https://cdn.example.test/v/a-hd.mp4')
      expect(slides[0].thumbnail?.url).toBe(cdn('a-cover'))
      expect(slides[1].thumbnail).toMatchObject({ url: cdn('b'), width: 960, height: 1280 })
      expect(slides[0].thumbnail).toMatchObject({ width: 1080, height: 1920 })
    })

    it('still finds the slides when the id in the address names the owner, not an object that holds them', async () => {
      const data = JSON.stringify({ owner: { id: '555', name: 'x' }, bucket: { nodes: [vid('a'), photo('b')] } })
      const { opened } = await run('/stories/555/9/', [json(data)])
      expect(extractMedia(received(opened).data)).toHaveLength(2)
    })

    it('fetches the page again when the live page holds only the slide on screen, and uses the fuller one', async () => {
      const { opened, fetches } = await run('/stories/555/9/', [json(page(photo('c')))], html(json(page(vid('a'), photo('b'), photo('c')))))
      expect(fetches).toBe(1)
      expect(extractMedia(received(opened).data)).toHaveLength(3)
    })

    it('keeps the live slides when the fetched page holds fewer or the fetch fails', async () => {
      const live = [json(page(vid('a'), photo('b')))]
      const fewer = await run('/stories/555/9/', live, html(json(page(photo('b')))))
      expect(extractMedia(received(fewer.opened).data)).toHaveLength(2)
      const failed = await run('/stories/555/9/', live)
      expect(extractMedia(received(failed.opened).data)).toHaveLength(2)
      expect(failed.alerts).toEqual([])
    })

    it('alerts and closes the window when neither the live page nor the fetched page holds any media', async () => {
      const { opened, alerts, closed } = await run('/stories/555/9/', [json('{"other":1}')], html(json('{"other":2}')))
      expect(opened).toEqual([])
      expect(messages(alerts)).toEqual(['Story data not found. Reload the story page and try again.'])
      expect(closed).toBe(1)
    })

    it('reads a story made only of photos, even when no object holds the id in the address', async () => {
      const data = JSON.stringify({ nodes: [photo('a'), photo('b')] })
      const { opened } = await run('/stories/555/9/', [json(data)], html(json(data)))
      expect(extractMedia(received(opened).data).map((s) => s.type)).toEqual(['image', 'image'])
    })

    it('skips a video with no file and a photo with no image', async () => {
      const data = JSON.stringify({ nodes: [{ id: 'v', __typename: 'Video' }, { id: 'p', __typename: 'Photo' }, photo('ok')] })
      const { opened } = await run('/stories/555/9/', [json(data)], html(json(data)))
      expect(extractMedia(received(opened).data)).toHaveLength(1)
    })

    it('reads only the bucket named in the address when the page holds several', async () => {
      const other = JSON.stringify({ data: { bucket: { id: '777', nodes: [vid('z')] } } })
      const { opened } = await run('/stories/555/9/', [json(other), json(page(photo('b')))])
      expect(extractMedia(received(opened).data)).toHaveLength(1)
    })
  })

  it('uses the first reel when the page lists several', async () => {
    const text = JSON.stringify({
      reels_media: [{ items: [story('first', 720)] }, { items: [story('second', 720), story('third', 720)] }],
    })
    const { opened } = await run('/stories/someuser/', [json(text)])
    expect(extractMedia(received(opened).data)).toHaveLength(1)
  })

  it('does not treat a post page as a story page', async () => {
    const post = { code: 'Cabc', ...logoutImage('p', 1000, 1000) }
    const { opened } = await run('/p/Cabc/', [json(reels(story('s', 720))), json(wrap(post))])
    expect(received(opened).kind).toBe('post')
  })

  describe('the page must hold the story of the user in the address bar', () => {
    const wrongUser = 'This page holds the story of another user. Reload the story page and try again.'
    const stale = (user: unknown) => [json(reelsOf(user, story('a', 720)))]

    it('with another user\'s data and no way to fetch the right one: alerts and opens nothing', async () => {
      const { opened, alerts, closed } = await run('/stories/otheruser/', stale({ username: 'someuser' }))
      expect(opened).toEqual([])
      expect(messages(alerts)).toEqual([wrongUser])
      expect(closed).toBe(1) // the blank window it opened is closed again
    })

    it('refuses it even when the address has a story id', async () => {
      expect(messages((await run('/stories/otheruser/4035379841310490256/', stale({ username: 'someuser' }))).alerts)).toEqual([wrongUser])
    })

    it('ignores letter case in the username', async () => {
      const { opened, alerts } = await run('/stories/SomeUser/', stale({ username: 'someuser' }))
      expect(alerts).toEqual([])
      expect(opened).toHaveLength(1)
    })

    it('accepts a reel that names no user', async () => {
      expect((await run('/stories/someuser/', stale(undefined))).opened).toHaveLength(1)
      expect((await run('/stories/someuser/', stale({}))).opened).toHaveLength(1)
    })
  })
})

describe('reel pages of the other shape (a video with progressive_urls, no code)', () => {
  const reelVideo = (id: string, w: number, h: number) => ({
    id,
    __typename: 'Video',
    width: w,
    height: h,
    preferred_thumbnail: { image: { uri: cdn(`${id}-cover`) } },
    videoDeliveryResponseFragment: {
      id: 'x',
      videoDeliveryResponseResult: {
        progressive_urls: [
          { progressive_url: `https://cdn.example.test/v/${id}-sd.mp4`, metadata: { quality: 'SD' } },
          { progressive_url: `https://cdn.example.test/v/${id}-hd.mp4`, metadata: { quality: 'HD' } },
        ],
      },
    },
  })
  const page = (...vids: unknown[]) => JSON.stringify({ data: { video: vids } })
  // The page's DASH manifest: video-only streams (xml-escaped urls) and an audio track.
  const rep = (label: number, kind = 'video') =>
    `<Representation id="r${label}" mimeType="${kind}/mp4" height="${label}" FBQualityLabel="${label}p"><BaseURL>https://cdn.example.test/d/${label}.mp4?a=1&amp;b=2</BaseURL></Representation>`
  const withDash = (v: ReturnType<typeof reelVideo>, ...labels: number[]) => {
    v.videoDeliveryResponseFragment.videoDeliveryResponseResult = {
      ...v.videoDeliveryResponseFragment.videoDeliveryResponseResult,
      dash_manifests: [{ manifest_xml: `<MPD>${labels.map((l) => rep(l)).join('')}${rep(0, 'audio')}</MPD>` }],
    } as never
    return v
  }
  const efg = (res: number) => `?efg=${encodeURIComponent(btoa(JSON.stringify({ vencode_tag: `xpv_progressive.X..C3.${res}.dash` })))}`
  const taggedHd = (v: ReturnType<typeof reelVideo>, res: number) => {
    v.videoDeliveryResponseFragment.videoDeliveryResponseResult.progressive_urls[1].progressive_url += efg(res)
    return v
  }

  it('sends the video named in the address, HD first, with its cover', async () => {
    const { opened, alerts } = await run('/reel/111/', [json(page(reelVideo('222', 480, 848), reelVideo('111', 1080, 1920)))])
    expect(alerts).toEqual([])
    const slides = postSlides(opened)
    expect(slides).toHaveLength(1)
    expect(slides[0].video?.url).toBe('https://cdn.example.test/v/111-hd.mp4')
    expect(slides[0].thumbnail).toMatchObject({ url: cdn('111-cover'), width: 1080, height: 1920 })
  })

  it('adds the sharpest video-only stream as a second, silent slide when it beats the file with sound', async () => {
    const v = withDash(taggedHd(reelVideo('111', 1080, 1920), 720), 360, 1080, 720)
    const { opened } = await run('/reel/111/', [json(page(v))])
    const slides = postSlides(opened)
    expect(slides.map((s) => [s.video?.res, s.video?.silent ?? false])).toEqual([
      [720, false],
      [1080, true],
    ])
    expect(slides[1].video?.url).toBe('https://cdn.example.test/d/1080.mp4?a=1&b=2') // the xml escape is undone
    expect(slides[1].thumbnail?.url).toBe(cdn('111-cover'))
  })

  it('adds no silent slide when the file with sound is as sharp as any stream', async () => {
    const v = withDash(taggedHd(reelVideo('111', 1080, 1920), 1080), 720, 1080)
    expect(postSlides((await run('/reel/111/', [json(page(v))])).opened)).toHaveLength(1)
    expect(postSlides((await run('/reel/111/', [json(page(reelVideo('111', 1080, 1920)))])).opened)).toHaveLength(1)
  })

  it('alerts when the reel has no playable files (nothing to send)', async () => {
    const v = reelVideo('111', 1080, 1920)
    v.videoDeliveryResponseFragment.videoDeliveryResponseResult.progressive_urls = []
    const { opened, alerts } = await run('/reel/111/', [json(page(v))])
    expect(opened).toEqual([])
    expect(messages(alerts)).toEqual(['Post data not found. Reload the post page and try again.'])
  })

  it('still sends the video when the reel has no cover', async () => {
    const v = reelVideo('111', 1080, 1920) as Record<string, unknown>
    delete v.preferred_thumbnail
    const [slide] = postSlides((await run('/reel/111/', [json(page(v))])).opened)
    expect(slide.video?.url).toBe('https://cdn.example.test/v/111-hd.mp4')
    expect(slide.thumbnail).toBeNull()
  })

  it('fetches the page again when the live page does not hold the reel', async () => {
    const { opened, fetches } = await run('/reel/111/', [json('{"other":1}')], html(json(page(reelVideo('111', 1080, 1920)))))
    expect(fetches).toBe(1)
    expect(postSlides(opened)[0].video?.url).toBe('https://cdn.example.test/v/111-hd.mp4')
  })

  it('does not take another reel on the page', async () => {
    const { opened, alerts } = await run('/reel/333/', [json(page(reelVideo('222', 480, 848)))])
    expect(opened).toEqual([])
    expect(messages(alerts)).toEqual(['Post data not found. Reload the post page and try again.'])
  })
})

describe('when the live page does not hold the data (opened by clicking inside the app)', () => {
  const reel = (username: string, name: string) =>
    JSON.stringify({ reels_media: [{ id: '1', user: { username }, items: [{ ...logoutImage(name, 720, 1280) }] }] })
  const post = (code: string, name: string) => wrap({ code, ...logoutImage(name, 1440, 1440) })
  /** Another page's data, as left in the live page by whatever was loaded first. */
  const home = [json('{"feed":[1,2,3]}')]

  it('story: fetches the page again and opens Sift with that data in the window it opened first', async () => {
    const { opened, alerts, fetches, closed } = await run('/stories/someuser/', home, html(json(reel('someuser', 'fresh'))))
    expect(alerts).toEqual([])
    expect(fetches).toBe(1)
    expect(closed).toBe(0)
    const h = received(opened)
    expect(h.kind).toBe('story')
    expect(extractMedia(h.data)[0].thumbnail?.url).toBe(cdn('fresh'))
  })

  it('story: the live page holds another user\'s story, the fetched page holds the right one', async () => {
    const { opened, alerts, fetches } = await run(
      '/stories/someuser/',
      [json(reel('olduser', 'stale'))],
      html(json(reel('someuser', 'fresh'))),
    )
    expect(alerts).toEqual([])
    expect(fetches).toBe(1)
    expect(extractMedia(received(opened).data)[0].thumbnail?.url).toBe(cdn('fresh'))
  })

  it('story: still refuses when the fetched page holds another user\'s story too', async () => {
    const { opened, alerts, closed } = await run('/stories/someuser/', home, html(json(reel('olduser', 'x'))))
    expect(opened).toEqual([])
    expect(messages(alerts)).toEqual(['This page holds the story of another user. Reload the story page and try again.'])
    expect(closed).toBe(1)
  })

  it('story: alerts and closes the window when the fetched page has no story data either', async () => {
    const { opened, alerts, closed } = await run('/stories/someuser/', home, html(json('{"other":1}')))
    expect(opened).toEqual([])
    expect(messages(alerts)).toEqual(['Story data not found. Reload the story page and try again.'])
    expect(closed).toBe(1)
  })

  it('story: alerts and closes the window when the fetch fails', async () => {
    const { opened, alerts, closed } = await run('/stories/someuser/', home, new Error('offline'))
    expect(opened).toEqual([])
    expect(messages(alerts)).toEqual(['Story data not found. Reload the story page and try again.'])
    expect(closed).toBe(1)
  })

  it('story: the failure alert says what the page and the fetched page held', async () => {
    const { alerts } = await run('/stories/someuser/', home, html(json('{"other":1}'), json(reel('olduser', 'x'))))
    expect(alerts[0].split('\n').slice(2)).toEqual([
      '[page: json=1 stories=0 | fetched: 200 len=' + html(json('{"other":1}'), json(reel('olduser', 'x'))).length + ' json=2 stories=1 | story of olduser]',
    ])
  })

  it('story: the failure alert names a failed fetch', async () => {
    const { alerts } = await run('/stories/someuser/', home, new Error('offline'))
    expect(alerts[0].split('\n').slice(2)).toEqual(['[page: json=1 stories=0 | fetch failed: Error: offline]'])
  })

  it('story: asks for the page the way a normal page load does', async () => {
    expect((await run('/stories/someuser/', home, html(json(reel('someuser', 'x'))))).accept).toBe('text/html')
  })

  it('post: fetches the page again and finds the post by its code', async () => {
    const { opened, alerts, fetches } = await run('/p/Cnew/', [json(post('Cold', 'old'))], html(json(post('Cnew', 'fresh'))))
    expect(alerts).toEqual([])
    expect(fetches).toBe(1)
    expect(postSlides(opened)[0].thumbnail?.url).toBe(cdn('fresh'))
  })

  it('post: alerts when the fetched page does not hold the post', async () => {
    const { opened, alerts } = await run('/p/Cnew/', home, html(json(post('Cother', 'x'))))
    expect(opened).toEqual([])
    expect(messages(alerts)).toEqual(['Post data not found. Reload the post page and try again.'])
  })
})

describe('profile pages (the picture is an <img> on the live page)', () => {
  const img = (alt: string, n: number): FakeImage => ({ alt, src: cdn(`pic${n}`), naturalWidth: n, naturalHeight: n })

  it('sends the widest picture whose alt names the user, at its natural size', async () => {
    const r = await run('/some.user/', [], undefined, [
      img("viewer's profile picture", 1080),
      img("some.user's profile picture", 150),
      img("Some.User's profile picture", 1080),
    ])
    const [s] = postSlides(r.opened)
    expect(postSlides(r.opened)).toHaveLength(1)
    expect(s.thumbnail).toMatchObject({ url: cdn('pic1080'), width: 1080, height: 1080 })
    expect(s.video).toBeNull()
    expect(r.fetches).toBe(0)
  })

  it('works without a trailing slash', async () => {
    const r = await run('/some.user', [], undefined, [img("some.user's profile picture", 320)])
    expect(postSlides(r.opened)[0].thumbnail?.width).toBe(320)
  })

  it('ignores pictures that have not loaded', async () => {
    const r = await run('/some.user/', [], undefined, [img("some.user's profile picture", 0)])
    expect(r.opened).toHaveLength(0)
    expect(messages(r.alerts)).toEqual(['Open a post or story page first.'])
  })

  it('does nothing special when no picture names the user', async () => {
    const r = await run('/explore/', [], undefined, [img("viewer's profile picture", 1080)])
    expect(r.opened).toHaveLength(0)
    expect(messages(r.alerts)).toEqual(['Open a post or story page first.'])
  })

  it('on your own profile, takes the big header picture, not the small sidebar one', async () => {
    const r = await run('/me/', [], undefined, [img("me's profile picture", 20), img("me's profile picture", 1080)])
    expect(postSlides(r.opened)[0].thumbnail?.width).toBe(1080)
  })

  it('finds the picture when the alt text is in another language', async () => {
    const r = await run('/some.user/', [], undefined, [img('Photo de profil de some.user', 1080)])
    expect(postSlides(r.opened)[0].thumbnail?.width).toBe(1080)
  })

  it('leaves post pages alone', async () => {
    const r = await run('/p/ABC/', [json(JSON.stringify({ code: 'ABC', ...logoutImage('a', 1000, 1000) }))], undefined, [
      img("abc's profile picture", 1080),
    ])
    expect(postSlides(r.opened)[0].thumbnail?.width).toBe(1000)
  })
})

describe('decodeHandoff', () => {
  const hash = (kind: string, s: string) => `#${kind}=${encodeURIComponent(btoa(s))}`
  it('decodes what the bookmarklet sends, with its kind', () => {
    expect(decodeHandoff(hash('post', '{"items":[]}'))).toEqual({ kind: 'post', data: '{"items":[]}' })
    expect(decodeHandoff(hash('story', '{"items":[]}'))).toEqual({ kind: 'story', data: '{"items":[]}' })
  })
  it('survives characters that need escaping in a URL', () => {
    const s = '{"u":"https://x.test/a?b=c&d=e+f/g=="}'
    expect(decodeHandoff(hash('post', s))?.data).toBe(s)
  })
  it.each(['', '#', '#other=abc', '#post=', '#story=', '#post=%%%', '#story=!!notbase64!!', '#poster=abc'])('returns null for %j', (h) => {
    expect(decodeHandoff(h)).toBeNull()
  })
})
