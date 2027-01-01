import { describe, expect, it } from "vitest";
import { instagramEmbedImages } from "../instagram";

const photo = "https://scontent.cdninstagram.com/a.jpg?x=1&y=2";
const other = "https://scontent.fbcdn.net/b.jpg";
const html = '<a href="/p/abc/" data-media-type="GraphImage"><img class="EmbeddedMediaImage" alt="Photo" src="https://scontent.cdninstagram.com/a.jpg?x=1&amp;y=2"></a>';
function embed(post: object) {
  return JSON.stringify({ contextJSON: JSON.stringify({
    gql_data: { shortcode_media: { shortcode: "abc", ...post } },
  }) });
}
function album(...nodes: object[]) {
  return embed({ __typename: "GraphSidecar", edge_sidecar_to_children: {
    edges: nodes.map(node => ({ node })),
  } });
}
const image = (display_url: string) => ({ __typename: "GraphImage", display_url });

describe("public Instagram embeds", () => {
  it("extracts a single image with null context and preserves signed query parameters", () => {
    expect(instagramEmbedImages(html + '{"contextJSON":null}', "abc")).toEqual([photo]);
  });
  it("preserves carousel order and skips unrelated images", () => {
    expect(instagramEmbedImages(album(image(other), image(photo)) + html, "abc")).toEqual([other, photo]);
  });
  it("does not deliver an incomplete album, a video cover or a different post", () => {
    expect(instagramEmbedImages(album(image(photo), { is_video: true }), "abc")).toEqual([]);
    expect(instagramEmbedImages(embed({ __typename: "GraphSidecar", edge_sidecar_to_children: {
      count: 2, edges: [{ node: image(photo) }],
    } }), "abc")).toEqual([]);
    expect(instagramEmbedImages(album(image(photo), image("https://example.org/a.jpg")), "abc")).toEqual([]);
    expect(instagramEmbedImages(html.replace("GraphImage", "GraphVideo"), "abc")).toEqual([]);
    expect(instagramEmbedImages(html, "xyz")).toEqual([]);
    expect(instagramEmbedImages(embed(image(other)), "xyz")).toEqual([]);
    expect(instagramEmbedImages(embed({ __typename: "GraphVideo", display_url: photo }) + html, "abc")).toEqual([]);
  });
  it.each(["http://cdninstagram.com/x", "https://cdninstagram.com.evil.example/a",
    "https://127.0.0.1/a", "https://user@fbcdn.net/x", "https://fbcdn.net:8443/x"])(
    "ignores untrusted sources %s", url => {
      expect(instagramEmbedImages(embed(image(url)), "abc")).toEqual([]);
    },
  );
});
