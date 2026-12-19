import { expect, it, vi, afterEach } from "vitest";
import { redditMedia, parseRedditEmbed } from "../reddit";
import { ytdlpFormatArgs } from "../ytdlpFormat";

afterEach(() => { vi.unstubAllGlobals(); });

it("preserves gallery order and ignores duplicate previews and unrelated hosts", () => {
  const slide = '<faceplate-img src="https://preview.redd.it/title-v0-b.jpeg?width=640">';
  expect(parseRedditEmbed(slide + slide + '<img src="https://preview.redd.it/a.png?s=123"><img src="https://example.org/c.png">'))
    .toEqual({ type: "images", data: ["https://i.redd.it/b.jpeg", "https://i.redd.it/a.png"] });
});

it("resolves mobile shares and chooses DASH over the poster", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 307, headers: { location: "https://www.reddit.com/r/aww/comments/abc/title/" } }))
    .mockResolvedValueOnce(new Response('<shreddit-player src="https://v.redd.it/xyz/HLSPlaylist.m3u8"><img src="https://preview.redd.it/a.png">'));
  vi.stubGlobal("fetch", fetch);
  const media = await redditMedia("https://reddit.com/r/aww/s/AbC123");
  expect(media).toEqual({ type: "video", data: "https://v.redd.it/xyz/DASHPlaylist.mpd" });
  expect(ytdlpFormatArgs(String(media?.data))[1]).toBe("bestvideo+bestaudio/best/bestvideo");
});

it("finds the subreddit for short links", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response("/r/aww/comments/abc/"))
    .mockResolvedValueOnce(new Response('<img src="https://preview.redd.it/a.png">'));
  vi.stubGlobal("fetch", fetch);
  expect(await redditMedia("https://redd.it/abc")).toEqual({ type: "images", data: ["https://i.redd.it/a.png"] });
  expect(fetch.mock.calls[1][0]).toBe("https://embed.reddit.com/r/aww/comments/abc/");
});
