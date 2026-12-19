type RedditMedia = { type: "images"; data: string[] } | { type: "video"; data: string };

function video(id: string): RedditMedia {
  return { type: "video", data: 'https://v.redd.it/' + id + '/DASHPlaylist.mpd' };
}

export function parseRedditEmbed(html: string): RedditMedia | null {
  const player = html.match(/<shreddit-player\b[^>]*\bsrc="https:\/\/v\.redd\.it\/([a-z0-9]+)\//i);
  if (player) return video(player[1]);

  // Reddit repeats each gallery slide as a background and a foreground image.
  const images = new Set<string>();
  for (const match of html.matchAll(/<(?:faceplate-img|img)\b[^>]*\bsrc="https:\/\/preview\.redd\.it\/(?:[\w-]+-v0-)?([a-z0-9]+\.(?:jpe?g|png|webp|gif))[?"]/gi)) {
    images.add("https://i.redd.it/" + match[1]);
    if (images.size === 10) break;
  }
  return images.size ? { type: "images", data: [...images] } : null;
}

const redditHost = /^(?:(?:www|old|new|m)\.)?reddit\.com$/i;

export async function redditMedia(raw: string): Promise<RedditMedia | null> {
  const url = new URL(raw);
  if (url.hostname === "i.redd.it" && /^\/[\w-]+\.(jpe?g|png|webp|gif)$/i.test(url.pathname)) {
    return { type: "images", data: ["https://i.redd.it" + url.pathname] };
  }
  if (url.hostname === "v.redd.it") {
    const id = url.pathname.match(/^\/([a-z0-9]+)(?:\/|$)/i);
    return id ? video(id[1]) : null;
  }
  if (!redditHost.test(url.hostname) && url.hostname !== "redd.it") return null;

  const options = { redirect: "manual", signal: AbortSignal.timeout(12000) } as const;
  let path = url.hostname === "redd.it" ? "/comments" + url.pathname : url.pathname;
  if (/^\/r\/[\w-]+\/s\/[a-z0-9]+\/?$/i.test(path)) {
    const response = await fetch("https://www.reddit.com" + path, options);
    await response.body?.cancel();
    const location = response.headers.get("location");
    if (!location) return null;
    const target = new URL(location, "https://www.reddit.com" + path);
    if (!redditHost.test(target.hostname)) return null;
    path = target.pathname;
  }

  const post = path.match(/^\/(?:(r\/[\w-]+|user\/[\w-]+)\/)?(?:comments|gallery)\/([a-z0-9]+)(?:\/|$)/i);
  if (!post) return null;
  const [, community, id] = post;
  const embed = async (prefix: string) => {
    const response = await fetch("https://embed.reddit.com/" + prefix + "/comments/" + id + "/", options);
    return response.ok ? response.text() : "";
  };
  let html = await embed(community || "r/all");
  // Short and gallery URLs omit the subreddit. The embed gives its canonical path.
  const canonical = html.match(/\/(r\/[\w-]+|user\/[\w-]+)\/comments\/([a-z0-9]+)\b/i);
  if (canonical && canonical[2] === id && canonical[1] !== community && canonical[1] !== "r/all") {
    html = await embed(canonical[1]);
  }
  return parseRedditEmbed(html);
}
