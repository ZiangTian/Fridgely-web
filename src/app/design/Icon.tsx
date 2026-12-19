import type { CSSProperties, ReactNode } from "react";

/** Line icons drawn on a 24-point grid, in the current text colour. */
const paths: Record<string, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />,
  // Eight even teeth around the centre, like the system gear.
  gear: (
    <>
      <circle cx="12" cy="12" r="2.7" />
      <path d="M9.88 5.59L10.14 3.3A8.9 8.9 0 0 1 13.86 3.3L14.12 5.59A6.75 6.75 0 0 1 15.03 5.97L16.84 4.53A8.9 8.9 0 0 1 19.47 7.16L18.03 8.97A6.75 6.75 0 0 1 18.41 9.88L20.7 10.14A8.9 8.9 0 0 1 20.7 13.86L18.41 14.12A6.75 6.75 0 0 1 18.03 15.03L19.47 16.84A8.9 8.9 0 0 1 16.84 19.47L15.03 18.03A6.75 6.75 0 0 1 14.12 18.41L13.86 20.7A8.9 8.9 0 0 1 10.14 20.7L9.88 18.41A6.75 6.75 0 0 1 8.97 18.03L7.16 19.47A8.9 8.9 0 0 1 4.53 16.84L5.97 15.03A6.75 6.75 0 0 1 5.59 14.12L3.3 13.86A8.9 8.9 0 0 1 3.3 10.14L5.59 9.88A6.75 6.75 0 0 1 5.97 8.97L4.53 7.16A8.9 8.9 0 0 1 7.16 4.53L8.97 5.97A6.75 6.75 0 0 1 9.88 5.59Z" />
    </>
  ),
  forkKnife: (
    <>
      <path d="M7 3v7.5M4.5 3v5a2.5 2.5 0 0 0 5 0V3M7 10.5V21" />
      <path d="M17.5 21V3c-2.2 1.2-3.5 3.8-3.5 7v3.5h3.5" />
    </>
  ),
  fridge: (
    <>
      <rect x="5.5" y="2.5" width="13" height="19" rx="2.5" />
      <path d="M5.5 10h13M8.5 5.5v2M8.5 13v3" />
    </>
  ),
  book: (
    <>
      <path d="M4.5 4.5A2 2 0 0 1 6.5 2.5H19v16H6.5a2 2 0 0 0-2 2z" />
      <path d="M4.5 20.5a2 2 0 0 0 2 1H19v-3M8.5 7h6.5" />
    </>
  ),
  cart: (
    <>
      <path d="M2.5 3.5h2.6l2.3 11.2a1.6 1.6 0 0 0 1.6 1.3h8.4a1.6 1.6 0 0 0 1.6-1.2l1.5-6.8H6.1" />
      <circle cx="9.5" cy="20" r="1.3" />
      <circle cx="17.5" cy="20" r="1.3" />
    </>
  ),
  cartPlus: (
    <>
      <path d="M2.5 3.5h2.6l2.3 11.2a1.6 1.6 0 0 0 1.6 1.3h8.4a1.6 1.6 0 0 0 1.6-1.2l1.5-6.8H6.1" />
      <circle cx="9.5" cy="20" r="1.3" />
      <circle cx="17.5" cy="20" r="1.3" />
      <path d="M13 8.5v4.5M10.8 10.8h4.4" />
    </>
  ),
  cartMinus: (
    <>
      <path d="M2.5 3.5h2.6l2.3 11.2a1.6 1.6 0 0 0 1.6 1.3h8.4a1.6 1.6 0 0 0 1.6-1.2l1.5-6.8H6.1" />
      <circle cx="9.5" cy="20" r="1.3" />
      <circle cx="17.5" cy="20" r="1.3" />
      <path d="M10.8 10.8h4.4" />
    </>
  ),
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" />
      <path d="m7.8 12.3 2.8 2.8 5.6-6" stroke="var(--icon-knockout, #fff)" />
    </>
  ),
  checkCircleOutline: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m7.8 12.3 2.8 2.8 5.6-6" />
    </>
  ),
  circle: <circle cx="12" cy="12" r="9" />,
  circleDotted: <circle cx="12" cy="12" r="9" strokeDasharray="1.2 3.2" />,
  circleDashed: <circle cx="12" cy="12" r="9" strokeDasharray="4 3" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  trash: (
    <>
      <path d="M4 6.5h16M9.5 6.5V4.2h5v2.3M6 6.5l1 13.3a1.5 1.5 0 0 0 1.5 1.4h7a1.5 1.5 0 0 0 1.5-1.4l1-13.3" />
      <path d="M10 10.5v6.5M14 10.5v6.5" />
    </>
  ),
  pencil: <path d="M15.5 4.5 19.5 8.5 8.5 19.5 3.8 20.2 4.5 15.5zM13.5 6.5l4 4" />,
  pencilSquare: (
    <>
      <path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
      <path d="M17.5 3.5 20.5 6.5 12 15l-3.8.8L9 12z" />
    </>
  ),
  chevronDown: <path d="m6 9.5 6 6 6-6" />,
  chevronLeft: <path d="M15 5.5 8.5 12l6.5 6.5" />,
  chevronRight: <path d="m9 5.5 6.5 6.5L9 18.5" />,
  question: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.8v.5" />
      <circle cx="12" cy="17" r=".6" fill="currentColor" />
    </>
  ),
  filter: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M7.5 9h9M9.3 12h5.4M11 15h2" />
    </>
  ),
  filterFill: (
    <>
      <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" />
      <path d="M7.5 9h9M9.3 12h5.4M11 15h2" stroke="var(--icon-knockout, #fff)" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.2 2" />
    </>
  ),
  clockFill: (
    <>
      <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" />
      <path d="M12 7v5l3.2 2" stroke="var(--icon-knockout, #fff)" />
    </>
  ),
  alarm: (
    <>
      <circle cx="12" cy="13" r="7.5" fill="currentColor" stroke="none" />
      <path d="M12 9.2v4.2l2.6 1.5" stroke="var(--icon-knockout, #fff)" />
      <path d="M4.5 5.5 7 3.5M19.5 5.5 17 3.5" />
    </>
  ),
  exclamation: (
    <>
      <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" />
      <path d="M12 7.2v6" stroke="var(--icon-knockout, #fff)" />
      <circle cx="12" cy="16.6" r=".9" fill="var(--icon-knockout, #fff)" stroke="none" />
    </>
  ),
  warning: (
    <>
      <path d="M10.3 4.2 2.9 17.5A2 2 0 0 0 4.6 20.5h14.8a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z" />
      <path d="M12 9.5v4.5" />
      <circle cx="12" cy="17" r=".6" fill="currentColor" />
    </>
  ),
  leaf: <path d="M5 19c0-8 5-13.5 15-14-0.3 9.5-5.8 15-14 14zM5 19l7.5-7.5" />,
  snowflake: <path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6M9.5 4.2 12 6.5l2.5-2.3M9.5 19.8 12 17.5l2.5 2.3" />,
  cabinet: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M12 4v16M9.5 10.5v3M14.5 10.5v3" />
    </>
  ),
  grid: (
    <>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="12" rx="2" />
      <path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h2" />
    </>
  ),
  paste: (
    <>
      <rect x="5" y="4.5" width="14" height="17" rx="2" />
      <rect x="8.5" y="2.5" width="7" height="4" rx="1.2" />
    </>
  ),
  external: <path d="M8 16 17 7M9 7h8v8" />,
  flame: <path d="M12 21.5c-3.9 0-6.5-2.7-6.5-6.3 0-3.8 3.2-5.8 3.8-10.2 2.6 1.4 4.6 4 4.6 6.6 1-.6 1.6-1.7 1.8-3 1.8 1.8 2.8 4.1 2.8 6.6 0 3.6-2.6 6.3-6.5 6.3z" />,
  cup: (
    <>
      <path d="M4.5 9h12v4.5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z" />
      <path d="M16.5 10.5h1.5a2.5 2.5 0 0 1 0 5h-1.8M3 21h15" />
    </>
  ),
  sparkles: <path d="M10 3.5c.6 3.6 2 5 5.5 5.5-3.5.6-4.9 2-5.5 5.5-.6-3.5-2-4.9-5.5-5.5 3.5-.5 4.9-1.9 5.5-5.5zM17.5 13c.4 2 1.1 2.7 3 3-1.9.4-2.6 1.1-3 3-.4-1.9-1.1-2.6-3-3 1.9-.3 2.6-1 3-3z" />,
  receipt: (
    <>
      <path d="M6 2.8h12v18.4l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z" />
      <path d="M9 7.5h6M9 11h6M9 14.5h3.5" />
    </>
  ),
  xCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m9 9 6 6M15 9l-6 6" />
    </>
  ),
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  cloud: <path d="M7.2 18.5h10.3a4 4 0 0 0 .5-7.97 6 6 0 0 0-11.5-1.4A4.75 4.75 0 0 0 7.2 18.5z" />,
  // A camera inside the corners of a viewfinder: photos read into the kitchen.
  cameraViewfinder: (
    <>
      <path d="M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" />
      <path d="M8 10.6c0-.6.5-1.1 1.1-1.1h1l.8-1.3h2.2l.8 1.3h1c.6 0 1.1.5 1.1 1.1v4.3c0 .6-.5 1.1-1.1 1.1H9.1c-.6 0-1.1-.5-1.1-1.1z" />
      <circle cx="12" cy="12.6" r="1.7" />
    </>
  ),
  // Lines of text inside the corners of a viewfinder: a reply being read.
  textViewfinder: (
    <>
      <path d="M4 8.5V6.5A2.5 2.5 0 0 1 6.5 4h2M15.5 4h2A2.5 2.5 0 0 1 20 6.5v2M20 15.5v2a2.5 2.5 0 0 1-2.5 2.5h-2M8.5 20h-2A2.5 2.5 0 0 1 4 17.5v-2" />
      <path d="M8.5 9.5h7M8.5 12h7M8.5 14.5h4.5" />
    </>
  ),
  sync: (
    <>
      <path d="M19.2 9.5A7.75 7.75 0 0 0 5.6 7.4L4.5 8.8" />
      <path d="M4.5 4.5v4.3h4.3" />
      <path d="M4.8 14.5a7.75 7.75 0 0 0 13.6 2.1l1.1-1.4" />
      <path d="M19.5 19.5v-4.3h-4.3" />
    </>
  ),
  wand: (
    <>
      <path d="m4 20 11-11M13 7l2 2" />
      <path d="M18 3v3M16.5 4.5h3M20 9v2M19 10h2M10 3v2M9 4h2" />
    </>
  ),
  chart: <path d="M4 20.5h16M7 17V11M12 17V6.5M17 17v-4" />,
  share: (
    <>
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" />
      <path d="M8 11H6a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 18 11h-2" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12M7.5 10.5 12 15l4.5-4.5" />
      <path d="M4.5 15.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5" />
      <circle cx="12" cy="7.8" r=".7" fill="currentColor" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  undo: <path d="M9 14.5 4 9.5l5-5M4 9.5h10a6 6 0 0 1 0 12h-3" />,
  hand: <path d="M8.5 13V5.8a1.5 1.5 0 0 1 3 0V11M11.5 10.5V4.5a1.5 1.5 0 0 1 3 0v6M14.5 10.5v-5a1.5 1.5 0 0 1 3 0V14c0 4.1-2.6 7-6.5 7-2.6 0-4.1-1.3-5.4-3.5L3.8 14.4a1.5 1.5 0 0 1 2.5-1.6L8.5 15" />,
  pan: (
    <>
      <ellipse cx="9.5" cy="13" rx="6.5" ry="5" />
      <path d="M15.6 11.5 21.5 9" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z" />
    </>
  ),
  returnKey: <path d="M19.5 5v6.5a2 2 0 0 1-2 2H5M9 9.5 5 13.5l4 4" />,
  stack: <path d="M12 3.5 21 8l-9 4.5L3 8zM3 12l9 4.5 9-4.5M3 16l9 4.5 9-4.5" />,
  person: (
    <>
      <circle cx="12" cy="7.5" r="4" />
      <path d="M4 20.5c.8-3.8 4-6 8-6s7.2 2.2 8 6" />
    </>
  ),
  docSearch: (
    <>
      <path d="M13.5 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h5M13.5 2.5l5 5v3M13.5 2.5v5h5" />
      <circle cx="16" cy="16" r="3" />
      <path d="m18.2 18.2 2.3 2.3" />
    </>
  ),
  importDown: (
    <>
      <path d="M12 3v11M7.5 9.5 12 14l4.5-4.5" />
      <path d="M8 6H6a1.5 1.5 0 0 0-1.5 1.5v12A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-12A1.5 1.5 0 0 0 18 6h-2" />
    </>
  ),
  smiley: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2" />
      <circle cx="9" cy="10" r=".8" fill="currentColor" />
      <circle cx="15" cy="10" r=".8" fill="currentColor" />
    </>
  ),
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  checklist: <path d="M4 6.5 5.5 8 8 5.5M4 12.5 5.5 14 8 11.5M4 18.5 5.5 20 8 17.5M11 7h9M11 13h9M11 19h9" />,
  bag: (
    <>
      <path d="M5 8h14l-1 12.5H6z" />
      <path d="M9 10V6.5a3 3 0 0 1 6 0V10" />
    </>
  ),
};

export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 20,
  className,
  style,
  label,
}: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** Gives the icon a spoken name; without one it's hidden from assistive tech. */
  label?: string;
}) {
  return (
    <svg
      className={className ? `icon ${className}` : "icon"}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {paths[name]}
    </svg>
  );
}
