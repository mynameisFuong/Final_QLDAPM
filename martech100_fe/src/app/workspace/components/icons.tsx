import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

function IconBase({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
      // Dark-mode browser extensions (Dark Reader and friends) rewrite
      // `stroke` and inject their own attributes before React hydrates, so
      // React reports a mismatch on every icon on the page — enough noise to
      // bury real errors. Suppressed in this one place rather than at the ~25
      // call sites. The cost: a genuine server/client difference in a
      // caller's `className` would go unreported on this element too.
      suppressHydrationWarning
    >
      {children}
    </svg>
  );
}

export function LogoMark(props: IconProps) {
  return (
    <svg aria-hidden="true" viewBox="0 0 42 32" fill="none" {...props}>
      <defs>
        {/* suppressHydrationWarning: see IconBase — an extension rewrites
            stopColor before hydration. */}
        <linearGradient id="logo-a" x1="2" y1="28" x2="21" y2="4">
          <stop stopColor="#2563EB" suppressHydrationWarning />
          <stop offset="1" stopColor="#60A5FA" suppressHydrationWarning />
        </linearGradient>
        <linearGradient id="logo-b" x1="21" y1="4" x2="40" y2="28">
          <stop stopColor="#1D4ED8" suppressHydrationWarning />
          <stop offset="1" stopColor="#7C3AED" suppressHydrationWarning />
        </linearGradient>
      </defs>
      <path d="M3 26 8.2 7.8c.9-3 5-3.4 6.5-.7L21 18.4l-4.4 8.1-4.5-9.1-2.4 9.2A3.5 3.5 0 0 1 3 26Z" fill="url(#logo-a)" />
      <path d="m21 18.4 6.3-11.3c1.5-2.7 5.6-2.3 6.5.7L39 26a3.5 3.5 0 0 1-6.7.6l-2.4-9.2-4.5 9.1c-1.4 2.9-5.6 2.9-7 0l-1.8-3.6 4.4-4.5Z" fill="url(#logo-b)" />
    </svg>
  );
}

export function MenuIcon(props: IconProps) {
  return <IconBase {...props}><path d="M5 7h14M5 12h14M5 17h14" /></IconBase>;
}

export function SearchIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></IconBase>;
}

export function HomeIcon(props: IconProps) {
  return <IconBase {...props}><path d="m3.5 10 8.5-7 8.5 7v9a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2v-9Z" /><path d="M9 21v-7h6v7" /></IconBase>;
}

export function PagesIcon(props: IconProps) {
  return <IconBase {...props}><rect x="4" y="3" width="16" height="15" rx="2" /><path d="M8 7h8M8 11h5M8 21h8" /></IconBase>;
}

export function TikTokIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M14 4v10.2a4.2 4.2 0 1 1-3.4-4.1" />
      <path d="M14 4c.7 2.8 2.4 4.4 5 4.8" />
    </IconBase>
  );
}

export function InboxIcon(props: IconProps) {
  return <IconBase {...props}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v10a2.5 2.5 0 0 1-2.5 2.5H15l-3 3-3-3H6.5A2.5 2.5 0 0 1 4 15.5v-10Z" /><path d="m8 10 2.5 2.5L16 8" /></IconBase>;
}

export function PostIcon(props: IconProps) {
  return <IconBase {...props}><rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 16h8M8 12l5-5 3 3-5 5H8v-3Z" /></IconBase>;
}

export function ReportIcon(props: IconProps) {
  return <IconBase {...props}><path d="M5 20V10M12 20V4M19 20v-7" /><path d="m4 14 7-6 4 3 5-5" /></IconBase>;
}

export function SettingsIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.6v-.2h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" /></IconBase>;
}

export function SunIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></IconBase>;
}

export function MoonIcon(props: IconProps) {
  return <IconBase {...props}><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" /></IconBase>;
}

export function BellIcon(props: IconProps) {
  return <IconBase {...props}><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" /></IconBase>;
}

export function RefreshIcon(props: IconProps) {
  return <IconBase {...props}><path d="M20 6v5h-5" /><path d="M18.2 16.5a8 8 0 1 1 .8-8L20 11" /></IconBase>;
}

export function QrCodeIcon(props: IconProps) {
  return <IconBase {...props}><rect x="3.5" y="3.5" width="6" height="6" rx="1" /><rect x="14.5" y="3.5" width="6" height="6" rx="1" /><rect x="3.5" y="14.5" width="6" height="6" rx="1" /><path d="M14.5 14.5h2.5v2.5M20.5 14.5v.01M14.5 20.5h.01M17.5 20.5h3v-3" /></IconBase>;
}

export function LayersIcon(props: IconProps) {
  return <IconBase {...props}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></IconBase>;
}

export function CheckIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="12" r="9" /><path d="m8 12 2.6 2.6L16.5 9" /></IconBase>;
}

export function AlertIcon(props: IconProps) {
  return <IconBase {...props}><path d="M10.3 4.1 2.7 18a2 2 0 0 0 1.8 3h15a2 2 0 0 0 1.8-3L13.7 4.1a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></IconBase>;
}

export function DocumentIcon(props: IconProps) {
  return <IconBase {...props}><path d="M6 2h8l4 4v16H6V2Z" /><path d="M14 2v5h5M9 12h6M9 16h6" /></IconBase>;
}

export function GridIcon(props: IconProps) {
  return <IconBase {...props}><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><rect x="14" y="14" width="6" height="6" rx="1" /></IconBase>;
}

export function ListIcon(props: IconProps) {
  return <IconBase {...props}><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r=".7" fill="currentColor" stroke="none" /><circle cx="4.5" cy="12" r=".7" fill="currentColor" stroke="none" /><circle cx="4.5" cy="18" r=".7" fill="currentColor" stroke="none" /></IconBase>;
}

export function SortIcon(props: IconProps) {
  return <IconBase {...props}><path d="M8 5v14M5 8l3-3 3 3M16 19V5M13 16l3 3 3-3" /></IconBase>;
}

export function FilterIcon(props: IconProps) {
  return <IconBase {...props}><path d="M4 5h16l-6.5 7.2V19l-3 1.5v-8.3L4 5Z" /></IconBase>;
}

export function ChevronDownIcon(props: IconProps) {
  return <IconBase {...props}><path d="m7 10 5 5 5-5" /></IconBase>;
}

export function ChevronLeftIcon(props: IconProps) {
  return <IconBase {...props}><path d="m15 18-6-6 6-6" /></IconBase>;
}

export function ChevronRightIcon(props: IconProps) {
  return <IconBase {...props}><path d="m9 18 6-6-6-6" /></IconBase>;
}

export function CloseIcon(props: IconProps) {
  return <IconBase {...props}><path d="m6 6 12 12M18 6 6 18" /></IconBase>;
}

export function UserIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></IconBase>;
}

export function UserPlusIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M19 8v6M22 11h-6" /></IconBase>;
}

export function CalendarIcon(props: IconProps) {
  return <IconBase {...props}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18M8 14h.01M12 14h.01M16 14h.01M8 17.5h.01M12 17.5h.01" /></IconBase>;
}

export function DownloadIcon(props: IconProps) {
  return <IconBase {...props}><path d="M12 3v12M7 10l5 5 5-5M4 20h16" /></IconBase>;
}

export function CommentIcon(props: IconProps) {
  return <IconBase {...props}><path d="M21 11.5a8.2 8.2 0 0 1-9 8.2 9.5 9.5 0 0 1-3.8-.9L3 20l1.4-4.5A8.2 8.2 0 1 1 21 11.5Z" /><path d="M8 12h.01M12 12h.01M16 12h.01" /></IconBase>;
}

export function MessageIcon(props: IconProps) {
  return <IconBase {...props}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="m4 7 8 6 8-6" /></IconBase>;
}

export function SparklesIcon(props: IconProps) {
  return <IconBase {...props}><path d="m12 3 1.2 3.8L17 8l-3.8 1.2L12 13l-1.2-3.8L7 8l3.8-1.2L12 3ZM5 14l.8 2.2L8 17l-2.2.8L5 20l-.8-2.2L2 17l2.2-.8L5 14ZM19 13l.7 1.8 1.8.7-1.8.7L19 18l-.7-1.8-1.8-.7 1.8-.7L19 13Z" /></IconBase>;
}

export function LikeIcon(props: IconProps) {
  return <IconBase {...props}><path d="M7.5 21H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3.5M7.5 21V10l3.2-6.1A2 2 0 0 1 14.5 5v4h4.1a2.5 2.5 0 0 1 2.4 3.2l-2 7A2.5 2.5 0 0 1 16.6 21H7.5Z" /></IconBase>;
}

export function ShareIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.7 10.7 6.6-4.3M8.7 13.3l6.6 4.3" /></IconBase>;
}

export function ExternalLinkIcon(props: IconProps) {
  return <IconBase {...props}><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" /></IconBase>;
}

export function MoreIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="19" cy="12" r="1" fill="currentColor" stroke="none" /></IconBase>;
}

export function PlayIcon(props: IconProps) {
  return <IconBase {...props}><circle cx="12" cy="12" r="9" /><path d="m10 8 6 4-6 4V8Z" fill="currentColor" stroke="none" /></IconBase>;
}

export function LinkIcon(props: IconProps) {
  return <IconBase {...props}><path d="m10 13.5 4-4" /><path d="M7.5 15.9 5.6 17.8a3.4 3.4 0 0 1-4.8-4.8l3.6-3.6a3.4 3.4 0 0 1 4.8 0M16.5 8.1l1.9-1.9a3.4 3.4 0 0 1 4.8 4.8l-3.6 3.6a3.4 3.4 0 0 1-4.8 0" /></IconBase>;
}

export function ImageIcon(props: IconProps) {
  return <IconBase {...props}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9" r="1.5" /><path d="m4 17 4.5-4 3.5 3 2.5-2 5.5 5" /></IconBase>;
}

export function VideoIcon(props: IconProps) {
  return <IconBase {...props}><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3v-4Z" /></IconBase>;
}

export function LightbulbIcon(props: IconProps) {
  return <IconBase {...props}><path d="M9 18h6M10 22h4" /><path d="M8.5 15.5a7 7 0 1 1 7 0c-.9.7-1 1.3-1 2.5h-5c0-1.2-.1-1.8-1-2.5Z" /></IconBase>;
}

export function ResetIcon(props: IconProps) {
  return <IconBase {...props}><path d="M4 7h10a6 6 0 1 1-5.2 9" /><path d="m7 4-3 3 3 3" /></IconBase>;
}

export function SendIcon(props: IconProps) {
  return <IconBase {...props}><path d="m3 11 18-8-8 18-2-8-8-2Z" /></IconBase>;
}

export function LogoutIcon(props: IconProps) {
  return <IconBase {...props}><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></IconBase>;
}
export function PinIcon({ filled = false, ...props }: IconProps & { filled?: boolean }) {
  return (
    <IconBase {...props} fill={filled ? "currentColor" : "none"}>
      <path d="M15 4.5l4.5 4.5-2.3 2.3-.7 4.2-3.9-3.9-4.9 4.9 4.9-4.9-3.9-3.9 4.2-.7L15 4.5Z" />
    </IconBase>
  );
}

export function PaperclipIcon(props: IconProps) {
  return <IconBase {...props}><path d="M21 12.5 12.5 21a5 5 0 0 1-7-7l8-8a3.5 3.5 0 1 1 5 5l-8 8a2 2 0 1 1-3-3l7.5-7.5" /></IconBase>;
}

export function TagIcon(props: IconProps) {
  return <IconBase {...props}><path d="M3 11V5a2 2 0 0 1 2-2h6l10 10-8 8L3 11Z" /><circle cx="7.5" cy="7.5" r="1.3" /></IconBase>;
}

export function TrashIcon(props: IconProps) {
  return <IconBase {...props}><path d="M4 7h16" /><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2" /><path d="M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13" /><path d="M10 11v6M14 11v6" /></IconBase>;
}
