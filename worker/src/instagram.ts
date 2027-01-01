function mediaUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

// Instagram embeds can store the post as a JSON string inside the page config.
export function instagramEmbedImages(html: string, shortcode: string): string[] {
  const match = html.match(/"contextJSON"\s*:\s*("(?:\\.|[^"\\])*")/);
  if (match) {
    try {
      const post = JSON.parse(JSON.parse(match[1]))?.gql_data?.shortcode_media;
      if (post) {
        if (post.shortcode !== shortcode || post.is_video) return [];
        const edges = post.edge_sidecar_to_children?.edges;
        if (post.__typename === "GraphSidecar") {
          if (!Array.isArray(edges) || !edges.length) return [];
          const count = post.edge_sidecar_to_children.count;
          if (count != null && count !== edges.length) return [];
          const images: string[] = [];
          for (const edge of edges) {
            const node = edge?.node;
            const url = mediaUrl(node?.display_url);
            if (!url || node.is_video || node.__typename !== "GraphImage") return [];
            images.push(url);
          }
          return images;
        }
        if (post.__typename !== "GraphImage") return [];
        const url = mediaUrl(post.display_url);
        if (url) return [url];
      }
    } catch {
      return [];
    }
  }

  // A single photo can have a null context. Never use a video or album cover.
  if (!html.includes('data-media-type="GraphImage"') ||
      !html.includes("/p/" + shortcode + "/") ||
      /data-media-type="Graph(?:Video|Sidecar)"/.test(html)) return [];
  const img = html.match(/<img\b[^>]*\sclass="EmbeddedMediaImage"[^>]*>/i)?.[0];
  const src = img?.match(/\ssrc="([^"]+)"/i)?.[1];
  const url = mediaUrl(src?.replace(/&amp;/g, "&"));
  return url ? [url] : [];
}
