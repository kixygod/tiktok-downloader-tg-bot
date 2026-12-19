import { describe, it, expect } from "vitest";
import { extractSupportedUrls } from "../urls";

describe("extractSupportedUrls", () => {
  it("извлекает TikTok ссылки", () => {
    const text = "Смотри https://www.tiktok.com/@user/video/123";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].url).toContain("tiktok.com");
    expect(result[0].platform).toBe("tiktok");
  });

  it("извлекает TikTok photo-карусели", () => {
    const text = "https://www.tiktok.com/@user/photo/7662829044961938710";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("tiktok");
    expect(result[0].url).toContain("/photo/");
  });

  it("извлекает короткие TikTok ссылки vm.tiktok.com", () => {
    const text = "https://vm.tiktok.com/abc123/";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("tiktok");
  });

  it("извлекает YouTube Shorts", () => {
    const text = "https://www.youtube.com/shorts/xyz789";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("youtube");
  });

  it("извлекает VK Clips", () => {
    const text = "https://vk.com/clip-123456789_123456";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("vk");
  });

  it.each([
    ["https://bsky.app/profile/example.com/post/3kabc123", "bluesky"],
    ["https://www.reddit.com/r/pics/comments/abc123/public_photo/", "reddit"],
    ["https://redd.it/abc123", "reddit"],
    ["https://www.reddit.com/r/aww/s/Abc123", "reddit"],
    ["https://reddit.com/comments/abc123", "reddit"],
    ["https://reddit.com/gallery/abc123", "reddit"],
    ["https://i.redd.it/example.jpeg", "reddit"],
    ["https://v.redd.it/example", "reddit"],
    ["https://www.pinterest.com/pin/123456789012345678/", "pinterest"],
    ["https://pin.it/AbC123", "pinterest"],
    ["https://www.flickr.com/photos/example/12345678901/", "flickr"],
    ["https://flic.kr/p/abc123", "flickr"],
    ["https://www.tumblr.com/example/123456789012345", "tumblr"],
    ["https://example.tumblr.com/post/123456789012345", "tumblr"],
    ["https://www.facebook.com/example/posts/1234567890", "facebook"],
    ["https://www.facebook.com/photo.php?fbid=1234567890", "facebook"],
    ["https://vk.com/photo-123456_789012", "vk"],
    ["https://vk.com/wall-123456_789012", "vk"],
    ["https://vk.com/album-123456_789012", "vk"],
  ])("извлекает ссылку на изображение %s", (url, platform) => {
    expect(extractSupportedUrls(url)).toContainEqual({ url, platform });
  });

  it("не принимает поддельные домены соцсетей", () => {
    const result = extractSupportedUrls("https://notreddit.com/r/pics/comments/abc123 https://fakebsky.app/profile/u/post/abc");
    expect(result).toHaveLength(0);
  });

  it("извлекает Instagram Reels", () => {
    const text = "https://www.instagram.com/reel/ABC123xyz/";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("instagram");
  });

  it("извлекает Instagram TV публикации", () => {
    const result = extractSupportedUrls("https://www.instagram.com/tv/ABC123xyz/");
    expect(result[0]?.platform).toBe("instagram");
  });

  it("извлекает Instagram посты (p/)", () => {
    const text = "https://www.instagram.com/p/ABC123xyz/";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("instagram");
  });

  it("извлекает X/Twitter (x.com …/status/id)", () => {
    const text = "Ссылка https://x.com/user/status/1234567890123456789";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].url).toContain("x.com");
    expect(result[0].platform).toBe("twitter");
  });

  it("извлекает twitter.com и mobile.twitter.com", () => {
    const a = extractSupportedUrls("https://twitter.com/foo/status/1");
    expect(a[0]?.platform).toBe("twitter");
    const b = extractSupportedUrls("https://mobile.twitter.com/bar/status/99?s=20");
    expect(b[0]?.platform).toBe("twitter");
    expect(b[0]?.url).toContain("s=20");
  });

  it("извлекает короткие t.co", () => {
    const text = "https://t.co/AbCd12";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("twitter");
  });

  it("извлекает /i/web/status/", () => {
    const text = "https://twitter.com/i/web/status/1234567890";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
    expect(result[0].platform).toBe("twitter");
  });

  it("убирает дубликаты", () => {
    const text = "https://tiktok.com/@u/video/1 https://tiktok.com/@u/video/1";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(1);
  });

  it("возвращает пустой массив для неподдерживаемых ссылок", () => {
    const text = "https://example.com/video";
    const result = extractSupportedUrls(text);
    expect(result).toHaveLength(0);
  });

  it("извлекает несколько ссылок разных платформ", () => {
    const text =
      "https://tiktok.com/@u/v/1 https://youtube.com/shorts/2 https://instagram.com/reel/3";
    const result = extractSupportedUrls(text);
    expect(result.length).toBeGreaterThanOrEqual(2);
  });
});
