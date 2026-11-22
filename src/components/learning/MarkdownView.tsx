import ReactMarkdown from "react-markdown";
import { isOwnImage, isSafeMarkdownHref } from "@/lib/learn-core";
import { cn } from "@/lib/utils";

/**
 * Lesson text. Raw HTML is dropped (`skipHtml`), links keep only safe schemes and open external sites in a new tab with
 * rel="noopener noreferrer", and images are shown only when they come from our own storage (/api/media/...).
 */
export function MarkdownView({ children, className }: { children: string; className?: string }) {
  return (
    <div className={cn("space-y-3 leading-relaxed [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:list-disc [&_ul]:pl-6", className)} data-testid="markdown">
      <ReactMarkdown
        skipHtml
        urlTransform={(url) => (isSafeMarkdownHref(url) || isOwnImage(url) ? url : "")}
        components={{
          a: ({ href, children: c }) => {
            if (!href || !isSafeMarkdownHref(href)) return <span>{c}</span>;
            const external = /^(https?:|mailto:)/i.test(href);
            return <a href={href} {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})} className="font-semibold text-primary underline underline-offset-2">{c}</a>;
          },
          img: ({ src, alt }) => (typeof src === "string" && isOwnImage(src) ? // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={alt ?? ""} loading="lazy" className="my-2 max-h-[28rem] max-w-full rounded-2xl" /> : null),
          h1: ({ children: c }) => <h2 className="mt-4 text-3xl font-bold">{c}</h2>,
          h2: ({ children: c }) => <h3 className="mt-4 text-2xl font-bold">{c}</h3>,
          h3: ({ children: c }) => <h4 className="mt-3 text-xl font-semibold">{c}</h4>,
          h4: ({ children: c }) => <h5 className="mt-3 text-lg font-semibold">{c}</h5>,
          blockquote: ({ children: c }) => <blockquote className="border-l-4 border-primary/50 pl-4 text-muted">{c}</blockquote>,
          code: ({ children: c }) => <code className="rounded-md bg-surface-2 px-1.5 py-0.5 font-mono text-[0.9em] ring-1 ring-line">{c}</code>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
