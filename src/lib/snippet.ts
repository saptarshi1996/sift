/**
 * Bookmarklet for story and post pages. Both pages add their media to the live page as a JSON
 * <script> after load, so it isn't in the original page source. The bookmarklet finds it,
 * keeps only the media fields, and opens Sift with them in the URL fragment (never sent to a
 * server): `#story=<base64>` on a story page, `#post=<base64>` on a post page. The JSON has
 * the shape the extractors read: {"items":[{video_versions, image_versions2}]} for a story,
 * {"items":[{"carousel_media":[...]}]} for a post.
 *
 * - Post: the object whose `code` is the code in the page URL (a carousel keeps its children).
 * - Story: the first reel's `items` under `reels_media`, only if the reel's user matches the user
 *   in the page URL.
 * - Highlight (`/stories/highlights/<id>/`): the reel whose `id` is `highlight:<id>` (it sits under a
 *   `...reels_media__connection` key, not `reels_media`). The id in the URL is what proves it is the
 *   right one, so there is no username check.
 * - Other story pages: when there is no reel of the shape above, every video (`playable_url...`) and
 *   photo object in the page's JSON becomes a slide. Checked against one saved page: the slides sit at
 *   `bucket.unified_stories_with_notes.edges[].node.attachments[0].media`; a video has `playable_url` and
 *   `previewImage.uri`, a photo has `image.uri`; sizes are in `image.width/height`.
 * - Other reels: the video whose `id` is the id in the address, from `videoDeliveryResponseFragment`
 *   (`progressive_urls`, HD first, a single file with sound; plus the sharpest video-only DASH stream as a second item marked `silent` when it beats the progressive one; the page also preloads the next reel, so the
 *   id picks the right one) with `preferred_thumbnail.image.uri` as the cover. Checked against one saved page.
 * - Profile page (`/<name>/`): the profile picture, an <img> on the live page whose alt holds the name, the
 *   widest one (1080x1080 with no size limit on the link, on the page it was checked against; the page as sent
 *   holds only a 150x150 one, so there is no fetch fallback). Sent as a one-item post.
 * - Post images: the first candidate is the original size and carries no width/height, so it is
 *   labelled with the item's original_width/original_height. If candidates do carry sizes, the
 *   largest one is used.
 *
 * The page only embeds the data of the page that was loaded first. Opening a story or post by
 * clicking inside the app changes the URL but not that data, so the live page either has none or
 * has another user's. In both cases the bookmarklet fetches the current URL again (the same
 * request as pressing reload) and reads the data from that HTML, which is what view-source
 * shows. The result window is opened first, while the click still counts, and pointed at Sift
 * when the fetch finishes.
 *
 * The code must not contain a literal percent sign (the browser percent-decodes a javascript:
 * URL before running it) and must not name the platform.
 */
const CORE =
  // keep the media fields of one item, with its biggest picture
  'const one=n=>{const a=n.image_versions2?.candidates??[];' +
  'const t=a.reduce((b,x)=>(x.width*x.height||0)>(b.width*b.height||0)?x:b,a[0]);' +
  'return{video_versions:(n.video_versions??[]).map(v=>({url:v.url})),' +
  'image_versions2:{candidates:t?[{url:t.url,width:t.width||n.original_width,height:t.height||n.original_height}]:[]}}};' +
  // find the first object for which `f` returns a value, in those of the page's JSON scripts `sc` that mention `needle`
  "const find=(sc,needle,f)=>{let r;const w=o=>{if(!o||typeof o!=='object'||r)return;r=f(o);if(r)return;for(const k in o)w(o[k])};" +
  "for(const s of sc)if(s.type==='application/json'&&s.textContent.includes(needle)){try{w(JSON.parse(s.textContent))}catch{}}return r};" +
  // other story pages: every video or photo object in the page's JSON (narrowed to the object whose id is the
  // first address segment, when that holds any), as {video_versions, image_versions2}; the HD url comes first
  "const media=(sc,bucket)=>{const out=[],seen={};const w=o=>{if(!o||typeof o!=='object')return;" +
  "const v=[o.playable_url_quality_hd,o.browser_native_hd_url,o.playable_url,o.browser_native_sd_url].filter((x,i,a)=>x&&a.indexOf(x)===i);" +
  "const im=o.preview_image?.uri||o.previewImage?.uri||o.photo_image?.uri||o.image?.uri;" +
  "if(v.length||(o.__typename==='Photo'&&im)){const key=o.id||v[0]||im;if(!seen[key]){seen[key]=1;" +
  "out.push({video_versions:v.map(url=>({url})),image_versions2:{candidates:im?[{url:im,width:o.image?.width||o.original_width||o.width,height:o.image?.height||o.original_height||o.height}]:[]}})}return}" +
  "for(const k in o)w(o[k])};" +
  "const root=find(sc,bucket,o=>o.id===bucket?o:null);" +
  "if(root)w(root);if(!out.length)for(const s of sc)if(s.type==='application/json'&&/playable_url|browser_native|Photo/.test(s.textContent)){try{w(JSON.parse(s.textContent))}catch{}}" +
  "return out};" +
  // one try on a list of scripts: {kind,json} on success, {error} otherwise (retry:1 when fetching the page again may help)
  'const attempt=sc=>{' +
  'if(/^\\/stories\\//.test(location.pathname)){' +
  "const seg=location.pathname.split('/');const hl=seg[2]==='highlights'?'highlight:'+seg[3]:'';" +
  "const reel=hl?find(sc,hl,o=>o.id===hl&&Array.isArray(o.items)&&o.items.length?o:null)" +
  ":find(sc,'reels_media',o=>Array.isArray(o.reels_media)&&o.reels_media[0]?.items?.length?o.reels_media[0]:null);" +
  "if(!reel&&!hl){const m=media(sc,seg[2]);if(m.length)return{kind:'story',json:JSON.stringify({items:m}),n:m.length,more:1}}" +
  "if(!reel)return{error:'Story data not found. Reload the story page and try again.',retry:1,why:'no story'};" +
  "const u=seg[2];" +
  "if(!hl&&reel.user?.username&&reel.user.username.toLowerCase()!==u.toLowerCase())" +
  "return{error:'This page holds the story of another user. Reload the story page and try again.',retry:1,why:'story of '+reel.user.username};" +
  "return{kind:'story',json:JSON.stringify({items:reel.items.map(one)})}}" +
  'const c=location.pathname.match(/\\/(?:p|reel|reels|tv)\\/([\\w-]+)/)?.[1];' +
  "if(!c)return{error:'Open a post or story page first.'};" +
  'const m=find(sc,c,o=>o.code===c&&(Array.isArray(o.carousel_media)||o.image_versions2||o.video_versions)?o:null);' +
  // other video pages (a reel): the video whose id is the one in the address; HD file first, then the rest
  "if(!m){const v=find(sc,c,o=>o.id===c&&o.videoDeliveryResponseFragment?o:null);if(v){" +
  "const pu=(v.videoDeliveryResponseFragment.videoDeliveryResponseResult?.progressive_urls??[]).filter(e=>e.progressive_url)" +
  ".sort((a,b)=>(b.metadata?.quality==='HD'?1:0)-(a.metadata?.quality==='HD'?1:0));" +
  "const th=v.preferred_thumbnail?.image?.uri;" +
  "const im={image_versions2:{candidates:th?[{url:th,width:v.width,height:v.height}]:[]}};" +
  "const it=[{video_versions:pu.map(e=>({url:e.progressive_url})),...im}];" +
  // the sharpest video-only stream, when it beats the file with sound: a second item, marked silent
  "const rs=u=>{try{return+JSON.parse(atob(new URL(u).searchParams.get('efg'))).vencode_tag.match(/\\.(\\d{3,4})\\./)[1]}catch{return 0}};" +
  "let top;for(const d of v.videoDeliveryResponseFragment.videoDeliveryResponseResult?.dash_manifests??[])" +
  "for(const g of String(d.manifest_xml||'').matchAll(/<Representation\\b([^>]*)>\\s*<BaseURL>([^<]*)<\\/BaseURL>/g)){" +
  "const a=g[1];if(!/mimeType=\\x22video/.test(a))continue;const q=+(a.match(/FBQualityLabel=\\x22(\\d+)p/)||[])[1]||0;" +
  "if(q>(top?.res||0))top={url:g[2].replace(/&amp;/g,'&'),res:q,silent:true}}" +
  "if(top&&top.res>Math.max(0,...pu.map(e=>rs(e.progressive_url))))it.push({video_versions:[top],...im});" +
  "if(pu.length)return{kind:'post',json:JSON.stringify({items:[{carousel_media:it}]})}}}" +
  "if(!m)return{error:'Post data not found. Reload the post page and try again.',retry:1,why:'no post'};" +
  'const k=m.carousel_media?.length?m.carousel_media:[m];' +
  "return{kind:'post',json:JSON.stringify({items:[{carousel_media:k.map(one)}]})}};"

/** The URL fragment key that carries the data: `#story=<base64>` or `#post=<base64>`. */
export type HandoffKind = 'story' | 'post'

/** The `javascript:` URL to bookmark. `siftUrl` is the page that receives the result. */
export function buildBookmarklet(siftUrl: string): string {
  const code =
    `(()=>{${CORE}` +
    `const to=r=>${JSON.stringify(siftUrl)}+'#'+r.kind+'='+encodeURIComponent(btoa(r.json));` +
    // what a list of scripts holds, for the failure alert: how many JSON scripts, how many mention the story data
    "const cnt=(sc,n)=>[...sc].filter(s=>s.type==='application/json'&&s.textContent.includes(n)).length;" +
    "const D=sc=>'json='+cnt(sc,'')+' stories='+cnt(sc,'reels_media');" +
    // a profile page (one path segment): its picture is an <img> on the live page, already at full size, so it is
    // sent as it is (no fetch: the page as sent holds only a small one); if there is no such picture, carry on
    "const pm=location.pathname.match(/^\\/([\\w.]+)\\/?$/);" +
    "if(pm){const nm=pm[1].toLowerCase();const im=[...document.images].filter(i=>i.naturalWidth&&i.alt.toLowerCase().includes(nm)).sort((a,b)=>b.naturalWidth-a.naturalWidth)[0];" +
    "if(im){window.open(to({kind:'post',json:JSON.stringify({items:[{carousel_media:[{video_versions:[],image_versions2:{candidates:[{url:im.currentSrc||im.src,width:im.naturalWidth,height:im.naturalHeight}]}}]}]})}));return}}" +
    'const r=attempt(document.scripts);' +
    'if(!r.error&&!r.more){window.open(to(r));return}' +
    'if(r.error&&!r.retry){alert(r.error);return}' +
    // `more`: the live page may hold only the slide on screen; the page as sent holds them all, so take the larger
    "const w=window.open('');const f={};const go=x=>{if(w)w.location.href=to(x);else window.open(to(x))};" +
    'fetch(location.href,{credentials:"same-origin",headers:{Accept:"text/html"}})' +
    ".then(x=>{f.s=x.status+(x.redirected?' redirected to '+new URL(x.url).pathname:'');return x.text()}).then(t=>{" +
    "const sc=new DOMParser().parseFromString(t,'text/html').scripts;" +
    "f.t='len='+t.length+' '+D(sc);" +
    'const r2=attempt(sc);' +
    'if(!r2.error&&(r.error||!(r.n>=r2.n))){go(r2);return}' +
    'if(!r.error){go(r);return}' +
    "if(w)w.close();alert(r2.error+'\\n\\n[page: '+D(document.scripts)+' | fetched: '+f.s+' '+f.t+' | '+r2.why+']')" +
    "}).catch(e=>{if(!r.error){go(r);return}if(w)w.close();alert(r.error+'\\n\\n[page: '+D(document.scripts)+' | fetch failed: '+e+']')})})()"
  return 'javascript:' + encodeURIComponent(code)
}
