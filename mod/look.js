// What the last look at the code hosts found, put together with the one before. Without imports, so that Node can test it.

/** `data` is what status.py's `remote` returned. A repository it couldn't read keeps its last pull requests on screen; the others get theirs. */
export function mergeLook(before, data) {
  const failed = new Set(data.failed ?? []),
    old = list => (list ?? []).filter(x => failed.has(x.repo));
  const both = key => [...old(before?.[key]), ...(data[key] ?? [])];
  return { ...data, me: data.me ?? before?.me ?? null, prs: both("prs"), reviews: both("reviews"), ended: both("ended"), heads: both("heads") };
}
