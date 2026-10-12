import React from 'react';
import { cn } from '@/lib/utils';

/**
 * The NexGPT mark.
 *
 * Two grey posts joined by a bright diagonal — "nex", a link. Drawn inline rather
 * than loaded from a file so it stays crisp at any size and needs no asset
 * round-trip. Geometry is copied verbatim from `scripts/make-icon.mjs` and
 * `public/favicon.svg`; if the mark changes, change it in all three.
 *
 * Everything is rectangular. There are deliberately no curves and no rounded
 * corners anywhere in this mark, matching the app's sharp geometry.
 */
export interface NexGPTMarkProps extends React.SVGAttributes<SVGSVGElement> {
  /** Rendered width/height in pixels. Height follows unless given. */
  size?: number;
  /** Show the hairline frame that the app icon carries. */
  framed?: boolean;
}

export const NexGPTMark: React.FC<NexGPTMarkProps> = ({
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
    aria-label="NexGPT"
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

export interface NexGPTLogoProps {
  /** Pixel size of the mark. */
  size?: number;
  /** Hide the wordmark and render the mark alone. */
  markOnly?: boolean;
  /** Text under the wordmark. */
  tagline?: string;
  className?: string;
}

/**
 * Mark plus wordmark, as used in the sidebar and the mobile header.
 *
 * The tagline sits at ink-600 rather than ink-500. The palette is inverted - ink-50 is
 * near-black and ink-950 is near-white - so the low numbers are the DARK ones and the
 * high numbers are the LIGHT ones. ink-500 (#a8aeb6) is legible; the dim greys people
 * reach for first, ink-400 (#363b43) and below, are almost invisible on the dark
 * backdrop and were what made the sign-in screen look washed out.
 */
export const NexGPTLogo: React.FC<NexGPTLogoProps> = ({
  size = 36,
  markOnly = false,
  tagline = 'Organize · Finish · Learn',
  className,
}) => (
  <div className={cn('flex items-center gap-2.5', className)}>
    <NexGPTMark size={size} />
    {markOnly ? null : (
      <div className="min-w-0 flex-1">
        <p className="font-display text-base font-bold tracking-tight text-ink-950">
          NexGPT
        </p>
        <p className="truncate text-[11px] text-ink-600">{tagline}</p>
      </div>
    )}
  </div>
);
