import React from 'react'

export type IconName =
  | 'locate' | 'fold' | 'unfold'
  | 'fish' | 'code' | 'video' | 'home' | 'chart' | 'grid' | 'globe' | 'external' | 'maximize' | 'minimize' | 'wrap' | 'plus' | 'search' | 'edit' | 'trash' | 'refresh' | 'copy' | 'check' | 'thumbUp' | 'thumbDown'
  | 'paperclip' | 'arrowUp' | 'stop' | 'chevronDown' | 'chevronRight' | 'sidebar' | 'close'
  | 'wrench' | 'x' | 'sparkle' | 'user' | 'users' | 'arrowDown' | 'more' | 'image' | 'file' | 'folder' | 'brain' | 'clock' | 'terminal' | 'layers'
  | 'relay' | 'shuffle' | 'repeat' | 'mail' | 'cornerDownRight' | 'arrowRight' | 'settings' | 'arrowLeft' | 'book' | 'history' | 'pin' | 'archive'
  | 'atSign' | 'sun' | 'moon' | 'cpu' | 'filter' | 'sliders' | 'sort' | 'chevronUp' | 'gitBranch' | 'reply' | 'quote'
  | 'alert' | 'errorCircle' | 'checkCircle' | 'shield' | 'info' | 'ask' | 'key' | 'plan' | 'bell' | 'eye' | 'eyeOff'
  | 'chat' | 'compose' | 'bolt' | 'star' | 'grip'

const PATHS: Partial<Record<IconName, React.ReactNode>> = {
  locate: <><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" /></>,
  fold: <path d="M6 4l6 5 6-5M6 20l6-5 6 5" />,
  unfold: <path d="M6 9l6-5 6 5M6 15l6 5 6-5" />,
  globe: <><circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" /></>,
  external: <path d="M14 4h6v6m0-6-9 9m-1-8H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  bolt: <path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6Z" />,
  star: <path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8Z" />,
  grip: <g fill="currentColor" stroke="none">{[6, 12, 18].map(y => <g key={y}><circle cx="9" cy={y} r="1.5" /><circle cx="15" cy={y} r="1.5" /></g>)}</g>,
  fish: <g fill="currentColor" stroke="none">
    <path fillRule="evenodd" d="M1.25 13.6C1.25 9 4.5 6.7 9 6.7c5.8 0 6.1 4.8 9.4 5.6-1.4-2.1-1.5-4.2-.4-6.5 2.2.8 3.5 2.4 3.6 4.3.8-.7 1.5-.9 2.3-.9-.2 2.8-1.6 4.6-4 5.4-1.9 4.2-5.6 6.2-10.1 6.2-4 0-6.6-1.9-7.8-4.5 2 .9 4.2 1 6.2.1.9-.4.5-1.5-.4-1.2-2.8.7-4.7 0-6.55-1.6ZM6 11.8a1.35 1.35 0 1 0 2.7 0 1.35 1.35 0 1 0-2.7 0Z" />
    <path className="cete_spout" d="M9.4 5.4Q3 3 6.2 1.9q2.3-.4 3.2 3.5M10.7 5.4Q11 .7 13.4 1q3.2 1-2.7 4.4" />
  </g>,
  code: <path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16" />,
  video: <><rect x="3" y="5.5" width="18" height="13" rx="3" /><path d="m10 9 5 3-5 3z" /></>,
  home: <path d="m3.5 10 8.5-7 8.5 7v9a2 2 0 0 1-2 2H15v-7H9v7H5.5a2 2 0 0 1-2-2Z" />,
  chart: <path d="M3 3v17h18M8 15V9m5 6V4m5 11v-4" />,
  grid: <><rect x="3" y="3" width="7" height="7" rx="2" /><rect x="14" y="3" width="7" height="7" rx="2" />
    <rect x="3" y="14" width="7" height="7" rx="2" /><rect x="14" y="14" width="7" height="7" rx="2" /></>,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></>,
  edit: <><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
  trash: <><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></>,
  refresh: <><path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" /><path d="M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16" /><path d="M20 20v-4h-4" /></>,
  maximize: <path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4" />,
  minimize: <path d="M4 8h4V4m8 0v4h4M4 16h4v4m8 0v-4h4" />,
  wrap: <path d="M3 5h18M3 10h14a4 4 0 0 1 0 8h-5m3-3-3 3 3 3M3 16h4" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M15 9V6.5A2.5 2.5 0 0 0 12.5 4h-6A2.5 2.5 0 0 0 4 6.5v6A2.5 2.5 0 0 0 6.5 15H9" /></>,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  thumbUp: <><path d="M7 11v9H4.5A1.5 1.5 0 0 1 3 18.5v-6A1.5 1.5 0 0 1 4.5 11H7Z" /><path d="M7 11l4-7a2.2 2.2 0 0 1 3.2 2.4L13.5 10h5a2 2 0 0 1 2 2.4l-1.3 6A2 2 0 0 1 17.2 20H7" /></>,
  thumbDown: <><path d="M17 13V4h2.5A1.5 1.5 0 0 1 21 5.5v6a1.5 1.5 0 0 1-1.5 1.5H17Z" /><path d="M17 13l-4 7a2.2 2.2 0 0 1-3.2-2.4L10.5 14h-5a2 2 0 0 1-2-2.4l1.3-6A2 2 0 0 1 6.8 4H17" /></>,
  paperclip: <path d="m20 11.5-8.1 8.1a5 5 0 0 1-7.1-7.1l8.5-8.5a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />,
  arrowUp: <path d="M12 19V5M6 11l6-6 6 6" />,
  arrowDown: <path d="M12 5v14M6 13l6 6 6-6" />,
  stop: <rect x="5" y="5" width="14" height="14" rx="2.5" fill="currentColor" stroke="none" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  sidebar: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9.5 4.5v15" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  key: <><circle cx="8" cy="15.5" r="4" /><path d="M10.9 12.6 19.5 4M15.5 8l3 3M13 10.5l2 2" /></>,
  ask: <><circle cx="12" cy="12" r="8.2" /><path d="M9.8 9.8a2.3 2.3 0 1 1 3.3 2.1c-.8.4-1.1.8-1.1 1.6M12 16.4v.1" /></>,
  info: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11.2v4.8M12 8v.1" /></>,
  alert: <><path d="M12 4.5 20.5 19h-17Z" /><path d="M12 10v4.2M12 16.6v.1" /></>,
  errorCircle: <><circle cx="12" cy="12" r="8.5" /><path d="M9.5 9.5l5 5M14.5 9.5l-5 5" /></>,
  checkCircle: <><circle cx="12" cy="12" r="8.5" /><path d="m8.8 12.2 2.2 2.2 4.4-4.6" /></>,
  shield: <><path d="M12 3.5 19 6.5v5.2c0 4.5-3 7.6-7 9-4-1.4-7-4.5-7-9V6.5L12 3.5Z" /><path d="M12 9v3.5M12 15.2v.1" /></>,
  bell: <><path d="M18 15.5H6l1.5-2.2V10a4.5 4.5 0 0 1 9 0v3.3L18 15.5Z" /><path d="M10 18.5a2 2 0 0 0 4 0" /></>,
  eye: <><path d="M2.5 12S6 6.5 12 6.5 21.5 12 21.5 12 18 17.5 12 17.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.5" /></>,
  eyeOff: <><path d="M3 3l18 18M10.5 6.7A9.5 9.5 0 0 1 12 6.5c6 0 9.5 5.5 9.5 5.5a17 17 0 0 1-3.2 3.6M6.3 8.1C4 9.7 2.5 12 2.5 12s3.5 5.5 9.5 5.5a9.3 9.3 0 0 0 3.7-.7" /></>,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  wrench: <path d="M14.5 6.5a4 4 0 0 0 5 5L21 13l-1.5 1.5-1.5-1.5-6.5 6.5a2.1 2.1 0 0 1-3-3L15 10l-1.5-1.5L15 7l-.5-.5ZM14.7 4a4 4 0 0 1 5.3 5.3l-2.6-.7-1.9-1.9L14.7 4Z" />,
  sparkle: <path d="M12 3.5 13.8 9a2 2 0 0 0 1.2 1.2l5.5 1.8-5.5 1.8a2 2 0 0 0-1.2 1.2L12 20.5 10.2 15A2 2 0 0 0 9 13.8L3.5 12 9 10.2A2 2 0 0 0 10.2 9L12 3.5Z" />,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4.5 21a7.5 7.5 0 0 1 15 0" /></>,
  users: <><circle cx="9" cy="8.5" r="3.5" /><path d="M3 19.5a6 6 0 0 1 12 0M16 5.2a3.5 3.5 0 0 1 0 6.6M18 14.5a6 6 0 0 1 3 5" /></>,
  more: <g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.65" /><circle cx="12" cy="12" r="1.65" /><circle cx="18.5" cy="12" r="1.65" /></g>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4.5 4 3.5 3-2.5 4.5 3.5" /></>,
  file: <><path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8L14 3.5Z" /><path d="M14 3.5V8h4.5" /></>,
  folder: <path d="M3.5 6.5a2 2 0 0 1 2-2h4.2l1.8 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-10Z" />,
  brain: <><path d="M9.5 4.5a3 3 0 0 0-3 3 3 3 0 0 0-2 5.2A3.2 3.2 0 0 0 7.5 18a2.5 2.5 0 0 0 4.5 1V6.5a2 2 0 0 0-2.5-2Z" /><path d="M14.5 4.5a3 3 0 0 1 3 3 3 3 0 0 1 2 5.2 3.2 3.2 0 0 1-3 5.3 2.5 2.5 0 0 1-4.5 1V6.5a2 2 0 0 1 2.5-2Z" /></>,
  layers: <><path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" /><path d="m3 12 9 4.5 9-4.5" /><path d="m3 16.5 9 4.5 9-4.5" /></>,
  plan: <path d="M11 6.5h9M11 12h9M11 17.5h9M4 6.5 5.5 8 8 5.5M4 12l1.5 1.5L8 11M4 17.5 5.5 19 8 16.5" />,
  terminal: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="m7.5 9.5 2.5 2.5-2.5 2.5M12.5 15h4" /></>,
  clock: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  shuffle: <path d="M16 4h4v4M4 20 20 4M20 16v4h-4M14.5 14.5 20 20M4 4l5.5 5.5" />,
  relay: <><path d="M4 8h13l-3-3M20 16H7l3 3" /></>,
  repeat: <><path d="M17 2.5 20.5 6 17 9.5" /><path d="M3.5 11.5V10a4 4 0 0 1 4-4h13" /><path d="M7 21.5 3.5 18 7 14.5" /><path d="M20.5 12.5V14a4 4 0 0 1-4 4h-13" /></>,
  mail: <><rect x="3.5" y="5.5" width="17" height="13" rx="2.5" /><path d="m4.5 7 7.5 5.5L19.5 7" /></>,
  cornerDownRight: <><path d="m15 10 5 5-5 5" /><path d="M4 4v7a4 4 0 0 0 4 4h12" /></>,
  arrowRight: <path d="M5 12h14M13 6l6 6-6 6" />,
  arrowLeft: <path d="M19 12H5M11 18l-6-6 6-6" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" /></>,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5V5.5Z" /><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /></>,
  pin: <><path d="m14 3 7 7-2.5.5-4 4-.5 4L5.5 10l4-.5 4-4L14 3Z" /><path d="M10 14 3 21" /></>,
  archive: <><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9m-9 4h4" /></>,
  history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></>,
  atSign: <><circle cx="12" cy="12" r="4" /><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
  moon: <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />,
  cpu: <><rect x="6" y="6" width="12" height="12" rx="2" /><rect x="9.5" y="9.5" width="5" height="5" rx="0.8" /><path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" /></>,
  sliders: <><path d="M4 8h8m6 0h2M4 16h2m6 0h8" /><circle cx="15" cy="8" r="2.6" /><circle cx="9" cy="16" r="2.6" /></>,
  filter: <path d="M4 7h16M7 12h10M10 17h4" />,
  sort: <><path d="M4 6h11M4 12h8M4 18h5M17 7v11m0 0-3-3m3 3 3-3" /></>,
  chevronUp: <path d="m18 15-6-6-6 6" />,
  gitBranch: <><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><path d="M6 8.5v7M18 8.5c0 4-3 5.5-12 5.5" /></>,
  chat: <><path d="M12 4c4.9 0 8.5 3.2 8.5 7.5S16.9 19 12 19c-1.2 0-2.3-.2-3.3-.5L4.5 20l1-3.7a7 7 0 0 1-2-4.8C3.5 7.2 7.1 4 12 4Z" /><path d="M8.5 10h7M8.5 13.3h4" /></>,
  compose: <><path d="M11.5 4.5H7A2.5 2.5 0 0 0 4.5 7v10A2.5 2.5 0 0 0 7 19.5h10a2.5 2.5 0 0 0 2.5-2.5v-4.5" /><path d="m11 13 8.5-8.5" /></>,
  reply: <><path d="M9 14 4 9l5-5" /><path d="M20 20v-7a4 4 0 0 0-4-4H4" /></>,
  quote: <><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10.5L6 19.5V16H6.5A2.5 2.5 0 0 1 4 13.5v-7Z" /><path d="M9.8 8.7v1.8c0 .65-.35 1.15-.9 1.4M14.8 8.7v1.8c0 .65-.35 1.15-.9 1.4" /></>,
}

export function Icon({ name, size = 16, strokeWidth = 2, className }: { name: IconName; size?: number; strokeWidth?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  )
}
