import React from 'react';
import { cn } from '@/lib/utils';

/**
 * The NexWork mark.
 *
 * Two grey posts joined by a bright diagonal — "nex", a link. Drawn inline rather
 * than loaded from a file so it stays crisp at any size and needs no asset
 * round-trip. Geometry is copied verbatim from `scripts/make-icon.mjs` and
 * `public/favicon.svg`; if the mark changes, change it in all three.
 *
 * Everything is rectangular. There are deliberately no curves and no rounded
 * corners anywhere in this mark, matching the app's sharp geometry.
 */
export interface NexWorkMarkProps extends React.SVGAttributes<SVGSVGElement> {
  /** Rendered width/height in pixels. Height follows unless given. */
  size?: number;
  /** Show the hairline frame that the app icon carries. */
  framed?: boolean;
}

export const NexWorkMark: React.FC<NexWorkMarkProps> = ({
  size = 32,
  framed = false,
  className,
  ...rest
}) => (
  <svg
    viewBox="0 0 512 512"
    width={size}
    height={size}
    role="img"
    aria-label="NexWork"
    className={cn('shrink-0', className)}
    {...rest}
  >
    <rect width="512" height="512" fill="#0b0b0c" />
    {framed ? (
      <rect
        x="26"
        y="26"
        width="460"
        height="460"
        fill="none"
        stroke="#2e2e33"
        strokeWidth="26"
      />
    ) : null}
    <path d="M146 150h56v212h-56z" fill="#a9aeb6" />
    <path d="M310 150h56v212h-56z" fill="#a9aeb6" />
    <path d="M146 150h56l164 212h-56z" fill="#f2f2f4" />
  </svg>
);

export interface NexWorkLogoProps {
  /** Pixel size of the mark. */
  size?: number;
  /** Hide the wordmark and render the mark alone. */
  markOnly?: boolean;
  /** Text under the wordmark. */
  tagline?: string;
  className?: string;
}

/** Mark plus wordmark, as used in the sidebar and the mobile header. */
export const NexWorkLogo: React.FC<NexWorkLogoProps> = ({
  size = 36,
  markOnly = false,
  tagline = 'Organize · Finish · Learn',
  className,
}) => (
  <div className={cn('flex items-center gap-2.5', className)}>
    <NexWorkMark size={size} />
    {markOnly ? null : (
      <div className="min-w-0 flex-1">
        <p className="font-display text-sm font-bold tracking-tight text-ink-950">
          NexWork
        </p>
        <p className="truncate text-[11px] text-ink-500">{tagline}</p>
      </div>
    )}
  </div>
);
