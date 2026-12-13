"use client";

import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { s } from "./styles";

interface MarkdownBodyProps {
  children: string;
}

/** True inside a fenced code block, so `code` renders as block text, not as an inline chip. */
const InBlock = createContext(false);

function Code({ children }: { children?: ReactNode }) {
  const block = useContext(InBlock);
  if (block) return <code className="mono">{children}</code>;
  return (
    <code className="mono" style={s.inlineCode}>
      {children}
    </code>
  );
}

/** True only for an absolute http(s) URL; relative, `javascript:`, `data:` and the like are not links. */
function isWebUrl(href: string | undefined): href is string {
  if (!href) return false;
  try {
    const { protocol } = new URL(href);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

const COMPONENTS: Components = {
  h1: ({ children }) => <h1 style={s.h1}>{children}</h1>,
  h2: ({ children }) => <h2 style={s.h2}>{children}</h2>,
  h3: ({ children }) => <h3 style={s.h3}>{children}</h3>,
  ul: ({ children }) => <ul style={s.ul}>{children}</ul>,
  ol: ({ children }) => <ol style={s.ol}>{children}</ol>,
  li: ({ children }) => <li style={s.li}>{children}</li>,
  p: ({ children }) => <p style={s.p}>{children}</p>,
  strong: ({ children }) => <strong style={s.strong}>{children}</strong>,
  // The body can come from an untrusted import or a repository: only http(s)
  // links are links (the rest render as text), they open outside the app
  // without the opener, and images are never fetched (a remote image would
  // call its host as soon as the preview shows).
  a: ({ children, href }) =>
    isWebUrl(href) ? (
      <a href={href} style={s.link} target="_blank" rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
  img: ({ alt }) => <span style={s.imageAlt}>{alt ? `[${alt}]` : "[image]"}</span>,
  pre: ({ children }) => (
    <InBlock.Provider value={true}>
      <pre className="mono" style={s.pre}>
        {children}
      </pre>
    </InBlock.Provider>
  ),
  code: ({ children }) => <Code>{children}</Code>,
};

/**
 * A skill body or project document rendered as Markdown with headings, lists
 * and code blocks styled for reading. Raw HTML in the body is not rendered
 * (no `rehype-raw`).
 */
export function MarkdownBody({ children }: MarkdownBodyProps) {
  return (
    <div style={s.root}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={COMPONENTS}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
