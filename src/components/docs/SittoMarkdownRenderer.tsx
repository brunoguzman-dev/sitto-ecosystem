import React from 'react';
import Link from 'next/link';
import type { InlineSegment, MarkdownBlock } from '@/lib/sitto-guides';

function renderInline(segments: InlineSegment[], keyPrefix: string): React.ReactNode {
  return segments.map((seg, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (seg.type === 'strong') {
      return (
        <strong key={key} className="font-semibold text-[var(--studio-ink)]">
          {seg.text}
        </strong>
      );
    }
    if (seg.type === 'code') {
      return (
        <code
          key={key}
          className="font-mono text-[12.5px] px-1.5 py-0.5 rounded-[5px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] text-[var(--studio-ink)]"
        >
          {seg.text}
        </code>
      );
    }
    if (seg.type === 'link') {
      const isExternal = seg.href.startsWith('https://');
      if (isExternal) {
        return (
          <a
            key={key}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-[#495F08] dark:text-[#B4D927] underline underline-offset-2 hover:opacity-80"
          >
            {seg.text}
          </a>
        );
      }
      return (
        <Link
          key={key}
          href={seg.href}
          className="font-medium text-[#495F08] dark:text-[#B4D927] underline underline-offset-2 hover:opacity-80"
        >
          {seg.text}
        </Link>
      );
    }
    return <React.Fragment key={key}>{seg.text}</React.Fragment>;
  });
}

export function SittoMarkdownRenderer({ blocks }: { blocks: MarkdownBlock[] }) {
  return (
    <div className="space-y-5 text-[14.5px] leading-relaxed text-[var(--studio-body)]">
      {blocks.map((block, idx) => {
        const key = `md-${idx}`;
        if (block.type === 'heading') {
          if (block.level === 1) {
            return (
              <h1
                key={key}
                id={block.id}
                className="text-[26px] sm:text-[30px] font-bold tracking-[-0.03em] text-[var(--studio-ink)] leading-tight"
              >
                {block.text}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2
                key={key}
                id={block.id}
                className="pt-4 mt-6 border-t border-[var(--studio-border)] text-[19px] sm:text-[21px] font-semibold tracking-[-0.02em] text-[var(--studio-ink)] scroll-mt-24"
              >
                {block.text}
              </h2>
            );
          }
          return (
            <h3
              key={key}
              id={block.id}
              className="pt-2 text-[16px] font-semibold text-[var(--studio-ink)] scroll-mt-24"
            >
              {block.text}
            </h3>
          );
        }

        if (block.type === 'paragraph') {
          return <p key={key}>{renderInline(block.segments, key)}</p>;
        }

        if (block.type === 'list') {
          const Tag = block.ordered ? 'ol' : 'ul';
          return (
            <Tag
              key={key}
              className={`space-y-2 pl-5 ${
                block.ordered ? 'list-decimal' : 'list-disc'
              } marker:text-[var(--studio-muted)]`}
            >
              {block.items.map((item, itemIdx) => (
                <li key={`${key}-li-${itemIdx}`} className="leading-relaxed">
                  {renderInline(item, `${key}-li-${itemIdx}`)}
                </li>
              ))}
            </Tag>
          );
        }

        if (block.type === 'blockquote') {
          return (
            <blockquote
              key={key}
              className="rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] px-4 py-3 text-[13.5px] text-[var(--studio-ink)] leading-relaxed"
            >
              {renderInline(block.segments, key)}
            </blockquote>
          );
        }

        if (block.type === 'code') {
          return (
            <pre
              key={key}
              className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-elevated)] p-4 text-[12.5px] font-mono text-[var(--studio-ink)] leading-relaxed"
            >
              <code>{block.code}</code>
            </pre>
          );
        }

        return (
          <div
            key={key}
            className="overflow-x-auto rounded-[12px] border border-[var(--studio-border)] bg-[var(--studio-surface)]"
          >
            <table className="w-full text-[13px] border-collapse">
              <thead>
                <tr className="border-b border-[var(--studio-border)] bg-[var(--studio-elevated)]">
                  {block.headers.map((header, hIdx) => (
                    <th
                      key={`${key}-th-${hIdx}`}
                      className="text-left px-4 py-2.5 font-semibold text-[var(--studio-ink)] whitespace-nowrap"
                    >
                      {renderInline(header, `${key}-th-${hIdx}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--studio-border)]">
                {block.rows.map((row, rIdx) => (
                  <tr key={`${key}-tr-${rIdx}`}>
                    {row.map((cell, cIdx) => (
                      <td
                        key={`${key}-td-${rIdx}-${cIdx}`}
                        className="px-4 py-2.5 align-top text-[var(--studio-body)] tabular-nums"
                      >
                        {renderInline(cell, `${key}-td-${rIdx}-${cIdx}`)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
