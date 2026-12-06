import type { ReactNode } from "react";

type Block =
  | { kind: "p"; text: string }
  | { kind: "h"; level: 3 | 4; text: string }
  | { kind: "ul" | "ol"; items: string[] };

/**
 * عرض بسيط لـ Markdown: بيبني عناصر React مش HTML،
 * فأي كود أو وسوم جاية من الـ AI بتتعرض كنص عادي ومش بتتنفذ.
 */
export function Markdown({ text }: { text: string }) {
  return <div className="md">{parseBlocks(text).map((block, i) => renderBlock(block, i))}</div>;
}

function parseBlocks(src: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];

  for (const raw of src.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    const bullet = /^[-*•]\s+(.+)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.+)$/.exec(line);
    const item = bullet ?? numbered;
    const kind: "ul" | "ol" | null = bullet ? "ul" : numbered ? "ol" : null;

    if (para.length > 0 && (!line || heading || item)) {
      blocks.push({ kind: "p", text: para.join(" ") });
      para = [];
    }

    if (!line) continue;

    if (heading) {
      blocks.push({ kind: "h", level: heading[1].length === 1 ? 3 : 4, text: heading[2] });
      continue;
    }

    if (item && kind) {
      const last = blocks[blocks.length - 1];
      if (last && (last.kind === "ul" || last.kind === "ol") && last.kind === kind) {
        last.items.push(item[1]);
      } else {
        blocks.push({ kind, items: [item[1]] });
      }
      continue;
    }

    para.push(line);
  }

  if (para.length > 0) blocks.push({ kind: "p", text: para.join(" ") });
  return blocks;
}

function renderBlock(block: Block, key: number): ReactNode {
  switch (block.kind) {
    case "p":
      return <p key={key}>{renderInline(block.text)}</p>;
    case "h":
      return block.level === 3 ? (
        <h3 key={key}>{renderInline(block.text)}</h3>
      ) : (
        <h4 key={key}>{renderInline(block.text)}</h4>
      );
    case "ul":
      return (
        <ul key={key}>
          {block.items.map((it, i) => (
            <li key={i}>{renderInline(it)}</li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol key={key}>
          {block.items.map((it, i) => (
            <li key={i}>{renderInline(it)}</li>
          ))}
        </ol>
      );
  }
}

function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    if (token.startsWith("**")) out.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith("`")) out.push(<code key={key++}>{token.slice(1, -1)}</code>);
    else out.push(<em key={key++}>{token.slice(1, -1)}</em>);
    last = m.index + token.length;
  }

  if (last < text.length) out.push(text.slice(last));
  return out;
}
