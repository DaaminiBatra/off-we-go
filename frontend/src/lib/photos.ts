/* Place photos from Wikipedia's page images (hosted on Wikimedia Commons).
   Fetched in the browser via the Wikipedia REST API (CORS-enabled, no key).
   Every photo is shown with a credit link back to its page. */
export interface Photo { src: string; credit: string; href: string }

const cache = new Map<string, Promise<Photo | null>>()

export function wikiPhoto(title: string | null | undefined): Promise<Photo | null> {
  if (!title) return Promise.resolve(null)
  if (!cache.has(title)) {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`
    cache.set(title, fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const src = d?.thumbnail?.source || d?.originalimage?.source
        if (!src) return null
        return { src, credit: 'Wikimedia Commons via Wikipedia', href: d?.content_urls?.desktop?.page ?? `https://en.wikipedia.org/wiki/${encodeURIComponent(title)}` }
      })
      .catch(() => null))
  }
  return cache.get(title)!
}
