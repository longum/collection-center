import type { SVGProps } from "react";

export type IconName =
  | "dashboard"
  | "category"
  | "material"
  | "batch"
  | "review"
  | "audit"
  | "library"
  | "rule"
  | "search"
  | "plus"
  | "edit"
  | "trash"
  | "refresh"
  | "check"
  | "x"
  | "alert"
  | "info"
  | "download"
  | "clock"
  | "lock"
  | "chevronRight"
  | "chevronDown"
  | "chevronLeft"
  | "filter"
  | "arrowLeft"
  | "undo"
  | "merge"
  | "eye"
  | "logout"
  | "user"
  | "panel"
  | "play"
  | "pause"
  | "copy"
  | "history"
  | "link"
  | "flask"
  | "sparkle"
  | "inbox"
  | "shield"
  | "cart"
  | "tag"
  | "sun"
  | "moon"
  | "command";

const PATHS: Record<IconName, string> = {
  dashboard: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  category: "M12 3 3 8l9 5 9-5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5",
  material: "M4 8l8-4 8 4v8l-8 4-8-4V8zM4 8l8 4 8-4M12 12v8",
  batch: "M4 12h4l2-6 4 12 2-6h4",
  review: "M4 5h16v14H4zM8 12l3 3 5-6",
  audit: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8.5 11l2 2 3.5-4",
  library: "M4 6c0-1.1 3.6-2 8-2s8 .9 8 2-3.6 2-8 2-8-.9-8-2zM4 6v12c0 1.1 3.6 2 8 2s8-.9 8-2V6M4 12c0 1.1 3.6 2 8 2s8-.9 8-2",
  rule: "M5 6h14M5 12h14M5 18h9",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  plus: "M12 5v14M5 12h14",
  edit: "M4 20h4l10-10-4-4L4 16v4zM14 6l4 4",
  trash: "M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13",
  refresh: "M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  alert: "M12 4 2.5 20h19L12 4zM12 10v4M12 17.5v.5",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8v.5",
  download: "M12 4v11M7 11l5 5 5-5M5 20h14",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v4l3 2",
  lock: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3",
  chevronRight: "M9 6l6 6-6 6",
  chevronDown: "M6 9l6 6 6-6",
  chevronLeft: "M15 6l-6 6 6 6",
  filter: "M4 5h16l-6 7v6l-4 2v-8L4 5z",
  arrowLeft: "M19 12H5M11 6l-6 6 6 6",
  undo: "M4 9h10a5 5 0 0 1 0 10H9M4 9l4-4M4 9l4 4",
  merge: "M7 4v6a4 4 0 0 0 4 4h2M17 20v-6a4 4 0 0 0-4-4h-2M7 4a2 2 0 1 0 0 .01M17 20a2 2 0 1 0 0 .01",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h9",
  user: "M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5",
  panel: "M4 5h16v14H4zM9 5v14",
  play: "M7 5l12 7-12 7V5z",
  pause: "M8 5v14M16 5v14",
  copy: "M9 9h11v11H9zM5 15V4h11",
  history: "M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5M12 8v4l3 2",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  flask: "M9 3h6M10 3v6L5 19a1 1 0 0 0 1 1.5h12A1 1 0 0 0 19 19l-5-10V3",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z",
  inbox: "M4 13l2-8h12l2 8v6H4v-6zM4 13h5a3 3 0 0 0 6 0h5",
  shield: "M12 3l7 3v5c0 5-3.5 8.5-7 10-3.5-1.5-7-5-7-10V6l7-3zM9 12l2 2 4-4",
  cart: "M4 5h2l2 10h9l2-7H7M9 20a1 1 0 1 0 0-.01M16 20a1 1 0 1 0 0-.01",
  tag: "M3 12V4h8l10 10-8 8L3 12zM7.5 8v.5",
  sun: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  command: "M9 4a3 3 0 1 0 0 6h6a3 3 0 1 0 0-6M9 20a3 3 0 1 1 0-6h6a3 3 0 1 1 0 6M9 10v4M15 10v4",
};

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 15, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
