"use client";

import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { isTopOverlay, openOverlay } from "@/lib/overlay";

export type IconName =
  | "heart" | "comment" | "share" | "bookmark" | "edit" | "trash" | "more"
  | "flag" | "ban" | "eye" | "eyeOff" | "users" | "globe" | "lock" | "cart"
  | "bell" | "search" | "back" | "close" | "send" | "camera" | "gallery"
  | "video" | "play" | "pause" | "volume" | "mute" | "check" | "checkCircle"
  | "checks" | "plus" | "minus" | "download" | "external" | "refresh"
  | "chevronLeft" | "chevronRight" | "chevronDown" | "grid" | "chart"
  | "message" | "userPlus" | "userCheck" | "logout" | "key" | "file"
  | "paperclip" | "usersPlus" | "pin" | "home" | "compass" | "reels"
  | "create" | "profile" | "menu" | "settings" | "shop" | "receipt"
  | "dumbbell" | "shield" | "flash" | "flashOff" | "switchCamera" | "xCircle"
  | "activity" | "droplet" | "flame" | "timer" | "reply" | "forward"
  | "list" | "printer" | "swap" | "headphones" | "music" | "mic"
  | "skipNext" | "skipPrev" | "trophy" | "moon" | "briefcase" | "badgeCheck"
  | "game" | "crown" | "apple" | "expand";

const PATHS: Record<IconName, ReactNode> = {
  heart: <path d="M12 20.7C6.4 16.9 3 13.6 3 9.9A4.9 4.9 0 0 1 12 6a4.9 4.9 0 0 1 9 3.9c0 3.7-3.4 7-9 10.8Z" />,
  comment: <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" />,
  share: <><path d="M22 2 11 13" /><path d="M22 2l-7 20-4-9-9-4Z" /></>,
  bookmark: <path d="M6 3.5h12V21l-6-4.2L6 21Z" />,
  edit: <><path d="M16.9 4.6a2.1 2.1 0 0 1 3 3L8.5 19l-4.2 1.2L5.5 16Z" /><path d="m14.8 6.7 2.5 2.5" /></>,
  trash: <><path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13" /><path d="M10 11v5.5M14 11v5.5" /></>,
  more: <><circle cx="5" cy="12" r="1.15" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1.15" fill="currentColor" stroke="none" /></>,
  flag: <><path d="M5.5 21V4" /><path d="M5.5 4.8c4-2.2 7 1.8 12 .2v8c-5 1.6-8-2.4-12-.2" /></>,
  ban: <><circle cx="12" cy="12" r="8.5" /><path d="m6 6 12 12" /></>,
  eye: <><path d="M2.8 12S6 5.5 12 5.5 21.2 12 21.2 12 18 18.5 12 18.5 2.8 12 2.8 12Z" /><circle cx="12" cy="12" r="3" /></>,
  eyeOff: <><path d="m4 4 16 16" /><path d="M10.6 6.2A9.6 9.6 0 0 1 12 6c6 0 9.2 6 9.2 6a17.4 17.4 0 0 1-3 3.7M6.6 7.3A16.8 16.8 0 0 0 2.8 12S6 18 12 18c1.5 0 2.8-.4 4-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" /></>,
  users: <><circle cx="9" cy="8.5" r="3.5" /><path d="M3.5 20c.8-3.2 2.8-4.8 5.5-4.8s4.7 1.6 5.5 4.8" /><path d="M15.5 5.6a3.5 3.5 0 0 1 0 5.8M17.8 15.6c1.5.7 2.4 2.1 2.9 4.4" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5s1.2-6.2 3.6-8.5Z" /></>,
  lock: <><rect x="5.5" y="10.5" width="13" height="9.5" rx="2" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /><circle cx="12" cy="15.2" r="1.15" fill="currentColor" stroke="none" /></>,
  cart: <><path d="M3 4h2l2.4 11.2a1.8 1.8 0 0 0 1.8 1.4h7.9a1.8 1.8 0 0 0 1.8-1.4L20.5 8H6" /><circle cx="9.5" cy="20.5" r="1" /><circle cx="17.5" cy="20.5" r="1" /></>,
  bell: <><path d="M18 16.5H6c1.2-1.4 1.8-3 1.8-5.5a4.7 4.7 0 0 1 8.4 0c0 2.5.6 4.1 1.8 5.5Z" /><path d="M10 20a2.2 2.2 0 0 0 4 0" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="m20.5 20.5-4.6-4.6" /></>,
  back: <path d="m14.5 5.5-6 6.5 6 6.5" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  send: <><path d="M21.5 2.5 11 13" /><path d="M21.5 2.5 14.8 21.5l-3.8-8.5-8.5-3.8Z" /></>,
  camera: <><path d="M4 8h2.2l1.7-2.5h8.2L17.8 8H20a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 8Z" /><circle cx="12" cy="13.5" r="3.6" /></>,
  // Fotos empilhadas (uma atrás da outra): inconfundível com a câmera.
  gallery: <><path d="M8.5 3.5h10A2.5 2.5 0 0 1 21 6v10" /><rect x="3" y="8" width="15" height="12.5" rx="2.5" /><circle cx="7.8" cy="12" r="1.5" /><path d="m4 19 4.2-4.2 3 3 2.2-2.2 3.6 3.4" /></>,
  video: <><rect x="3" y="6.5" width="12.5" height="11" rx="2.5" /><path d="m15.5 10.8 5.5-3.3v9l-5.5-3.3" /></>,
  play: <path d="m9 7 8 5-8 5Z" fill="currentColor" stroke="none" />,
  pause: <path d="M8 5v14M16 5v14" />,
  volume: <><path d="M4 10v4h4l5 4.5v-13L8 10H4Z" /><path d="M16 9a4.2 4.2 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></>,
  mute: <><path d="M4 10v4h4l5 4.5v-13L8 10H4Z" /><path d="m16.5 9.5 5 5m0-5-5 5" /></>,
  check: <path d="m4.5 12.5 5 5 10-11" />,
  checkCircle: <><circle cx="12" cy="12" r="8.5" /><path d="m8.3 12.4 2.6 2.6 5-5.6" /></>,
  checks: <><path d="m2.8 13.2 4.2 4.2L15 9.4" /><path d="m11.5 17.4 1.6 1.6 8-8" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  download: <><path d="M12 4v11m0 0 4.5-4.5M12 15 7.5 10.5" /><path d="M4.5 19.5h15" /></>,
  external: <><path d="M13.5 4.5H20V11" /><path d="M19.5 5 11 13.5" /><path d="M20 14v5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19V6A1.5 1.5 0 0 1 5.5 4.5H10" /></>,
  refresh: <><path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 3.8v4h-4" /></>,
  chevronLeft: <path d="m14.5 5.5-6 6.5 6 6.5" />,
  chevronRight: <path d="m9.5 5.5 6 6.5-6 6.5" />,
  chevronDown: <path d="m5.5 9.5 6.5 6 6.5-6" />,
  grid: <><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>,
  chart: <><path d="m4 17 5-6 4 3 7-8" /><path d="M15 6h5v5" /></>,
  message: <><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.3A8.5 8.5 0 1 1 21 11.5Z" /><path d="M8.5 11h.01M12.5 11h.01M16.5 11h.01" /></>,
  userPlus: <><circle cx="10" cy="8.5" r="3.5" /><path d="M4.5 20c.8-3.2 2.8-4.8 5.5-4.8 1.5 0 2.8.5 3.8 1.6" /><path d="M18.5 15v6M15.5 18h6" /></>,
  userCheck: <><circle cx="10" cy="8.5" r="3.5" /><path d="M4.5 20c.8-3.2 2.8-4.8 5.5-4.8 1.4 0 2.6.4 3.6 1.4" /><path d="m15.5 18.5 2 2 4-4.5" /></>,
  logout: <><path d="M14.5 4H7A2.5 2.5 0 0 0 4.5 6.5v11A2.5 2.5 0 0 0 7 20h7.5" /><path d="M10 12h10.5m0 0-3.5-3.5M20.5 12 17 15.5" /></>,
  key: <><circle cx="8" cy="15.5" r="4.5" /><path d="m11.2 12.3 8.3-8.3M16.5 7l3 3M13.8 9.7l2.2 2.2" /></>,
  file: <><path d="M7 3.5h7L19 8.5v12H7Z" /><path d="M14 3.5v5h5" /></>,
  paperclip: <path d="m20.5 11.5-8.8 8.8a5.2 5.2 0 0 1-7.4-7.4l9.2-9.2a3.5 3.5 0 0 1 4.9 4.9l-9 9a1.8 1.8 0 0 1-2.5-2.5l8-8" />,
  usersPlus: <><circle cx="9" cy="8.5" r="3.5" /><path d="M3.5 20c.8-3.2 2.8-4.8 5.5-4.8s4.7 1.6 5.5 4.8" /><path d="M18 5v6M15 8h6" /></>,
  pin: <><path d="M9 4h6l-.8 6 3.3 3.5H6.5L9.8 10Z" /><path d="M12 13.5V21" /></>,
  home: <><path d="m3 10.5 9-7.5 9 7.5" /><path d="M5.5 9.5V21h13V9.5" /><path d="M9.5 21v-6h5v6" /></>,
  compass: <><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5Z" /></>,
  reels: <><rect x="4" y="4" width="16" height="16" rx="4.5" /><path d="m10 9 5 3-5 3Z" /></>,
  create: <><rect x="4" y="4" width="16" height="16" rx="4.5" /><path d="M12 8v8M8 12h8" /></>,
  profile: <><circle cx="12" cy="8" r="4" /><path d="M4.5 21c1.4-3.6 4.1-5.4 7.5-5.4s6.1 1.8 7.5 5.4" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h10" />,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  shop: <><path d="M5.5 8h13l-1 12.5h-11Z" /><path d="M9 10V6.5a3 3 0 0 1 6 0V10" /></>,
  receipt: <><path d="M6 3h12v18l-2-1.5L14 21l-2-1.5L10 21l-2-1.5L6 21Z" /><path d="M9 8h6M9 12h6" /></>,
  dumbbell: <path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11" />,
  shield: <><path d="M12 3 5 5.8v5.4c0 4.6 2.9 7.9 7 9.8 4.1-1.9 7-5.2 7-9.8V5.8Z" /><path d="m9 11.8 2.1 2.1L15.5 9.5" /></>,
  flash: <path d="M13 2.5 4.8 13.5H11L9.8 21.5 18.5 10H12Z" />,
  flashOff: <><path d="m4 4 16 16" /><path d="M13 2.5 7.8 9.5M9.8 21.5l1-6.5H5.5l2.3-3" /></>,
  switchCamera: <><path d="M20 8.5A8 8 0 0 0 5.6 5.2L4 7" /><path d="M4 3.8V7h3.2" /><path d="M4 15.5a8 8 0 0 0 14.4 3.3L20 17" /><path d="M20 20.2V17h-3.2" /></>,
  xCircle: <><circle cx="12" cy="12" r="8.5" /><path d="m9 9 6 6m0-6-6 6" /></>,
  activity: <path d="M3 12h4l2.5-6 4 12L16 12h5" />,
  droplet: <path d="M12 3.5c2.8 3.6 6 7.3 6 11a6 6 0 0 1-12 0c0-3.7 3.2-7.4 6-11Z" />,
  flame: <path d="M12 3c.8 3.2-.6 4.8-2 6.4C8.7 10.9 8 12.3 8 14a4.5 4.5 0 0 0 9 0c0-1.6-.8-2.8-1.7-4-.4 1-1 1.7-1.8 2.2.3-3-.3-6.2-1.5-9.2Z" />,
  timer: <><circle cx="12" cy="13.5" r="7" /><path d="M12 10v3.5l2.5 1.5M9.5 3.5h5M12 3.5v3" /></>,
  reply: <><path d="M9.5 7 4.5 12l5 5" /><path d="M4.5 12H14a5.5 5.5 0 0 1 5.5 5.5V20" /></>,
  forward: <><path d="m14.5 7 5 5-5 5" /><path d="M19.5 12H10a5.5 5.5 0 0 0-5.5 5.5V20" /></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11" /><path d="m3.5 6 1 1 2-2.2M3.5 12l1 1 2-2.2M3.5 18l1 1 2-2.2" /></>,
  printer: <><path d="M7 8V3.5h10V8" /><rect x="4" y="8" width="16" height="8" rx="2" /><path d="M7 13.5h10v7H7Z" /></>,
  swap: <><path d="M4 8h13m0 0-3.5-3.5M17 8l-3.5 3.5" /><path d="M20 16H7m0 0 3.5 3.5M7 16l3.5-3.5" /></>,
  headphones: <><path d="M4.5 15v-2.5a7.5 7.5 0 0 1 15 0V15" /><rect x="3.5" y="14" width="4" height="6.5" rx="1.8" /><rect x="16.5" y="14" width="4" height="6.5" rx="1.8" /><path d="M19.5 20.5c0 1-1 1.8-2.8 1.8H13" /></>,
  music: <><path d="M9 18.5V6l10-2v11.5" /><circle cx="6.5" cy="18.5" r="2.5" /><circle cx="16.5" cy="15.5" r="2.5" /></>,
  mic: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5" /></>,
  skipNext: <><path d="m6 6 8 6-8 6Z" fill="currentColor" stroke="none" /><path d="M17.5 5.5v13" /></>,
  skipPrev: <><path d="m18 6-8 6 8 6Z" fill="currentColor" stroke="none" /><path d="M6.5 5.5v13" /></>,
  expand: <path d="M8 3.5H3.5V8M16 3.5h4.5V8M8 20.5H3.5V16M16 20.5h4.5V16" />,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z" />,
  briefcase: <><rect x="3" y="8" width="18" height="12" rx="2.5" /><path d="M9 8V6a3 3 0 0 1 3-3h0a3 3 0 0 1 3 3v2M3 13h18" /></>,
  badgeCheck: <><path d="m12 3 1.9 1.7 2.5-.4.9 2.4 2.4.9-.4 2.5L21 12l-1.7 1.9.4 2.5-2.4.9-.9 2.4-2.5-.4L12 21l-1.9-1.7-2.5.4-.9-2.4-2.4-.9.4-2.5L3 12l1.7-1.9-.4-2.5 2.4-.9.9-2.4 2.5.4Z" /><path d="m9.3 12.3 1.9 1.9 3.6-3.9" /></>,
  trophy: <><path d="M8 4h8v5a4 4 0 0 1-8 0Z" /><path d="M8 5.5H5.5a2.5 2.5 0 0 0 2.6 4.4M16 5.5h2.5a2.5 2.5 0 0 1-2.6 4.4" /><path d="M12 13v3.5M8.5 20.5h7M10 16.5h4l.7 4H9.3Z" /></>,
  game: <><path d="M7.5 8h9a5 5 0 0 1 5 5c0 2-1.4 3.5-3.2 3.5-1.2 0-2-.6-2.8-1.5H8.5c-.8.9-1.6 1.5-2.8 1.5C3.9 16.5 2.5 15 2.5 13a5 5 0 0 1 5-5Z" /><path d="M7 11v3M5.5 12.5h3" /><circle cx="15.8" cy="11.2" r="1" fill="currentColor" stroke="none" /><circle cx="18" cy="13.4" r="1" fill="currentColor" stroke="none" /></>,
  crown: <><path d="m3.5 8 4.2 3.6L12 5l4.3 6.6L20.5 8l-1.6 9.5H5.1Z" /><path d="M5.5 20.5h13" /></>,
  apple: <><path d="M12 7.5c.2-2 1.4-3.4 3.5-3.8.1 2.1-1.1 3.6-3.5 3.8Z" /><path d="M12 8c-1-1.2-2.6-1.8-4.2-1.2C5.4 7.7 4.3 10.4 5 13.4c.7 3.2 2.7 6.6 4.6 6.6 1 0 1.4-.5 2.4-.5s1.4.5 2.4.5c1.9 0 3.9-3.4 4.6-6.6.7-3-.4-5.7-2.8-6.6C14.6 6.2 13 6.8 12 8Z" /></>,
};

export function Icon({
  name,
  size = 24,
  filled = false,
  className = "",
}: {
  name: IconName;
  size?: number;
  filled?: boolean;
  className?: string;
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  // Movah Play: o M da logo em degradê com um playzinho no canto.
  if (name === "reels") {
    const grad = `movah-play-grad-${uid}`;
    return (
      <svg
        className={`ui-icon movah-play-icon ${className}`.trim()}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id={grad} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#7c00ff" />
            <stop offset="38%" stopColor="#c026d3" />
            <stop offset="68%" stopColor="#ec008c" />
            <stop offset="100%" stopColor="#ff6a00" />
          </linearGradient>
        </defs>
        <rect x="2.2" y="2.2" width="19.6" height="19.6" rx="5.5" fill="#050308" stroke={`url(#${grad})`} strokeWidth="1.7" />
        {/* Mesmo M arredondado da logo oficial, só reduzido pra caber no ícone. */}
        <g transform="translate(-0.05 -0.1) scale(0.225)">
          <path
            d="M30.0 72.3 Q26 76 26.0 70.5 L26.0 31.8 Q26 28 29.8 28.0 L37.1 28.0 Q39 28 40.1 29.6 L46.9 38.8 Q50 43 53.1 38.8 L59.9 29.6 Q61 28 62.9 28.0 L70.2 28.0 Q74 28 74.0 31.8 L74.0 70.5 Q74 76 70.0 72.3 L61.2 64.1 Q60 63 60.0 61.3 L60.0 50.5 Q60 45 56.5 49.2 L52.9 53.5 Q50 57 47.1 53.5 L43.5 49.2 Q40 45 40.0 50.5 L40.0 61.3 Q40 63 38.8 64.1 L30.0 72.3 Z"
            fill={`url(#${grad})`}
          />
        </g>
        <circle cx="17.4" cy="17.4" r="4.7" fill={`url(#${grad})`} stroke="#050308" strokeWidth="1.4" />
        <path d="m16.1 15.3 3.4 2.1-3.4 2.1Z" fill="#ffffff" />
      </svg>
    );
  }
  return (
    <svg
      className={`ui-icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  icon: IconName;
  label: string;
  count?: number;
  active?: boolean;
  filled?: boolean;
  danger?: boolean;
  size?: number;
}

export function IconButton({
  icon,
  label,
  count,
  active = false,
  filled = false,
  danger = false,
  size = 24,
  className = "",
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={`icon-action ${active ? "active" : ""} ${danger ? "danger" : ""} ${className}`.trim()}
      aria-label={count === undefined ? label : `${label}: ${count}`}
      aria-pressed={active || undefined}
      title={label}
      {...props}
    >
      <Icon name={icon} size={size} filled={filled} />
      {count !== undefined && <span className="icon-action-count">{count}</span>}
    </button>
  );
}

export interface ActionMenuItem {
  icon: IconName;
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
  selected?: boolean;
}

export function ActionMenu({
  label = "Mais opções",
  items,
  className = "",
  align = "right",
  onOpenChange,
}: {
  label?: string;
  items: ActionMenuItem[];
  className?: string;
  align?: "left" | "right";
  /** Avisa quem está atrás (ex.: story pausa com a folha aberta). */
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const [dragY, setDragY] = useState(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLSpanElement>(null);
  const dragStartRef = useRef<number | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  useEffect(() => { onOpenChangeRef.current = onOpenChange; }, [onOpenChange]);

  // Folha aberta é camada do topo: voltar do aparelho/Esc fecha só ela,
  // o foco entra na folha e volta pro botão que abriu.
  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    onOpenChangeRef.current?.(true);
    const overlay = openOverlay(() => setOpen(false));
    const focusTimer = window.setTimeout(() => {
      sheetRef.current
        ?.querySelector<HTMLElement>(".action-menu-item:not([disabled])")
        ?.focus();
    }, 30);
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && isTopOverlay(overlay.id)) {
        event.preventDefault();
        setOpen(false);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener("keydown", onKey);
      overlay.release();
      onOpenChangeRef.current?.(false);
      trigger?.focus?.();
    };
  }, [open]);

  if (!items.length) return null;

  // A folha é renderizada fora das colunas (portal no corpo da página):
  // dentro de lista/conversa com rolagem ela era cortada nas bordas.
  // No computador fica junto ao botão, sempre inteira dentro da tela;
  // no celular vira folha inferior sólida.
  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect && window.innerWidth > 860) {
      const width = 272;
      const estimatedHeight = items.length * 52 + 24;
      const left = Math.min(
        Math.max(8, align === "left" ? rect.left : rect.right - width),
        window.innerWidth - width - 8,
      );
      const below = rect.bottom + 6;
      if (below + estimatedHeight <= window.innerHeight - 8) {
        setPos({ left, top: below });
      } else {
        setPos({ left, bottom: Math.max(8, window.innerHeight - rect.top + 6) });
      }
    } else {
      setPos(null);
    }
    setDragY(0);
    setOpen(true);
  }

  function onHandlePointerDown(event: ReactPointerEvent) {
    dragStartRef.current = event.clientY;
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
  }
  function onHandlePointerMove(event: ReactPointerEvent) {
    if (dragStartRef.current === null) return;
    setDragY(Math.max(0, event.clientY - dragStartRef.current));
  }
  function onHandlePointerUp() {
    if (dragY > 70) setOpen(false);
    dragStartRef.current = null;
    setDragY(0);
  }

  return (
    <span className={`action-menu ${className}`.trim()}>
      <button
        type="button"
        ref={triggerRef}
        className="icon-action action-menu-trigger"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={toggle}
      >
        <Icon name="more" size={24} />
      </button>
      {open && createPortal(
        <>
          <button
            type="button"
            className="action-menu-backdrop"
            aria-label="Fechar opções"
            onClick={() => setOpen(false)}
          />
          <span
            ref={sheetRef}
            className={`action-menu-sheet align-${align}`}
            role="menu"
            aria-label={label}
            style={{
              ...(pos ? { left: pos.left, right: "auto", top: pos.top, bottom: pos.bottom } : {}),
              ...(dragY ? { transform: `translateY(${dragY}px)`, animation: "none" } : {}),
            }}
          >
            <span
              className="action-menu-handle"
              aria-hidden="true"
              onPointerDown={onHandlePointerDown}
              onPointerMove={onHandlePointerMove}
              onPointerUp={onHandlePointerUp}
              onPointerCancel={onHandlePointerUp}
            />
            {items.map((item) => (
              <button
                type="button"
                role={item.selected === undefined ? "menuitem" : "menuitemradio"}
                key={item.label}
                className={`action-menu-item ${item.danger ? "danger" : ""}`}
                disabled={item.disabled}
                aria-checked={item.selected}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
              >
                <span className="action-menu-item-icon"><Icon name={item.icon} size={21} /></span>
                <span>{item.label}</span>
                {item.selected && <Icon name="check" size={19} className="action-menu-selected" />}
              </button>
            ))}
            <button type="button" className="action-menu-cancel" onClick={() => setOpen(false)}>
              Cancelar
            </button>
          </span>
        </>,
        document.body,
      )}
    </span>
  );
}
