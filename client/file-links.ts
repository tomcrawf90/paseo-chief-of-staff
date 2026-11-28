/**
 * A reply, inline: bold, code and links. Pure, so what is found and what is
 * drawn are the same walk and can be tested without a renderer.
 */

/** Bold, inline code and links, in one pass; everything else stays as written. */
const INLINE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\[[^\]\n]*\]\([^)\s]+\)|https?:\/\/[^\s)<>]+)/g;

export type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "code"; text: string }
  | { kind: "link"; text: string; url: string };

/**
 * One line of Markdown as tokens. A plain URL's trailing punctuation is
 * dropped from what it opens, not from what it shows.
 */
export function inlineTokens(text: string): InlineToken[] {
  // Splitting on a capturing group interleaves plain text (even indexes) with the tokens it matched.
  return text.split(INLINE).flatMap((part, index): InlineToken[] => {
    if (part === "") return [];
    if (index % 2 === 0) return [{ kind: "text", text: part }];
    if (part.startsWith("`")) return [{ kind: "code", text: part.slice(1, -1) }];
    if (part.startsWith("**") || part.startsWith("__")) return [{ kind: "bold", text: part.slice(2, -2) }];
    const link = /^\[([^\]]*)\]\(([^)]+)\)$/.exec(part);
    const url = (link?.[2] ?? part).replace(/[.,;:]+$/, "");
    const label = link === null ? part : link[1] === "" ? url : (link[1] ?? url);
    return [{ kind: "link", text: label, url }];
  });
}
