/* Original hand-drawn style doodles. Strokes use currentColor (ink), fills use
   the sunny palette. Slightly wobbly paths keep them feeling sketched. */
import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

function Svg({ size = 48, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="currentColor"
      strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      {children}
    </svg>
  )
}

export const Suitcase = (p: P) => (
  <Svg {...p}>
    <path d="M10 22c0-2 1.5-3.2 3.4-3.2h37.4c2 0 3.2 1.3 3.2 3.3l-.4 26.6c0 2-1.4 3.3-3.3 3.3H13.6c-2 0-3.3-1.4-3.3-3.4z" fill="#ffb31f" />
    <path d="M24 18.6v-5c0-1.4 1-2.4 2.4-2.4h11.4c1.4 0 2.4 1 2.4 2.4v5" />
    <path d="M10.6 33.5c13 2.6 29.6 2.4 43-.2" />
    <path d="M22 26v22M42.4 26.4l-.2 21.8" />
    <circle cx="20" cy="43" r="3" fill="#ff7a8a" /><path d="M44 40l5 3-5 3" />
  </Svg>
)

export const Mountains = (p: P) => (
  <Svg {...p}>
    <path d="M4 52 22.5 22l9 13.6L39.2 25 60 52z" fill="#c9ece6" />
    <path d="M18.6 28.4l3.9 3 3.6-3.4M35.4 30.6l3.6 2.4 3.4-3" />
    <circle cx="49" cy="14" r="5" fill="#ffb31f" />
  </Svg>
)

export const Chai = (p: P) => (
  <Svg {...p}>
    <path d="M14 26h30l-3 22.6c-.3 2-1.7 3.2-3.6 3.2H21c-2 0-3.3-1.3-3.6-3.3z" fill="#fffdf4" />
    <path d="M15.3 32.5c9 1.5 18.6 1.4 27.6-.2l-1.9 15.9c-.3 2-1.6 3-3.4 3H21.6c-1.8 0-3.1-1.2-3.4-3z" fill="#e8930a" />
    <path d="M44 30c6-1 8.8 2 7.8 6.2-.9 3.6-4.4 5-8.8 4.4" />
    <path d="M24 20c-2-3 2-5 0-9M31 20c-2-3 2-5 0-9M38 20c-2-3 2-5 0-9" />
  </Svg>
)

export const AutoRickshaw = (p: P) => (
  <Svg {...p}>
    <path d="M10 44V28c0-7 6-13 14-13h14c6 0 10.6 4.5 11.4 10l2.6 19z" fill="#ffb31f" />
    <path d="M10 30h20V16M30 30l14.4-.2" />
    <path d="M36 30v14" />
    <path d="M6 44h50" />
    <circle cx="17" cy="48" r="5" fill="#fffdf4" /><circle cx="46" cy="48" r="5" fill="#fffdf4" />
    <path d="M22 21h4M50 34l4-1" />
  </Svg>
)

export const Compass = (p: P) => (
  <Svg {...p}>
    <circle cx="32" cy="33" r="21" fill="#fffdf4" />
    <circle cx="32" cy="33" r="16.5" strokeDasharray="2 5" />
    <path d="m32 17 5.4 16L32 49l-5.4-16z" fill="#ff7a8a" />
    <path d="M32 33l5.4 0L32 49z" fill="#22306b" />
    <path d="M32 8v4M28.5 8h7" />
  </Svg>
)

export const PaperPlane = (p: P) => (
  <Svg {...p}>
    <path d="M6 30 57 9 45 53 31 39z" fill="#fffdf4" />
    <path d="M57 9 31 39l-2 12 7-8" />
    <path d="M4 50c6-1 10-4 13-8" strokeDasharray="3 4" />
  </Svg>
)

export const MapPin = (p: P) => (
  <Svg {...p}>
    <path d="M32 58S14 39.5 14 26.4C14 16 22 9 32 9s18 7 18 17.4C50 39.5 32 58 32 58z" fill="#ff7a8a" />
    <circle cx="32" cy="26" r="6.5" fill="#fffdf4" />
  </Svg>
)

export const Passport = (p: P) => (
  <Svg {...p}>
    <rect x="15" y="8" width="34" height="48" rx="4" fill="#1e9c8f" />
    <circle cx="32" cy="28" r="9" stroke="#fffdf4" />
    <path d="M23.4 28h17.2M32 19c-3.6 5-3.6 13 0 18M32 19c3.6 5 3.6 13 0 18" stroke="#fffdf4" />
    <path d="M24 46h16" stroke="#fffdf4" />
  </Svg>
)

export const Globe = (p: P) => (
  <Svg {...p}>
    <circle cx="32" cy="30" r="20" fill="#c9ece6" />
    <path d="M18 22c5 2 8 0 10 4s-3 7 1 10 1 8 5 10M38 12c-1 4 3 6 7 6s6 4 4 8" />
    <path d="M24 55h16M32 50v5" />
  </Svg>
)

export const Fort = (p: P) => (
  <Svg {...p}>
    <path d="M8 54V26h6v5h6v-5h6v5h4V18h8v13h4v-5h6v5h6v-5h4v28z" fill="#ff7a8a" fillOpacity={0.35} />
    <path d="M27 54V44c0-3 2.2-5 5-5s5 2 5 5v10" fill="#fffdf4" />
    <path d="M34 18V9l7 3-7 3" />
  </Svg>
)

export const Leaf = (p: P) => (
  <Svg {...p}>
    <path d="M12 52C10 30 24 12 54 10c1 26-15 42-42 42z" fill="#c9ece6" />
    <path d="M12 52C24 40 34 30 46 20M24 40l-1-9M33 31l10 1" />
  </Svg>
)

export const Bowl = (p: P) => (
  <Svg {...p}>
    <path d="M8 30h48c-1 13-10 21-24 21S9 43 8 30z" fill="#ffb31f" />
    <path d="M22 51l-1 5h22l-1-5" />
    <path d="M40 10l-10 18M48 12 36 28" />
    <path d="M18 30c1-4 4-6 7-5M28 30c1-4 4-5 7-4" />
  </Svg>
)

export const Palette = (p: P) => (
  <Svg {...p}>
    <path d="M32 9C17 9 7 19.5 7 32c0 12 10 22 22 22 4 0 5.6-2.6 4-5.6-1.6-3 0-6 4-6h6c7 0 14-5.6 14-13C57 18 46 9 32 9z" fill="#fffdf4" />
    <circle cx="20" cy="30" r="4" fill="#ff7a8a" /><circle cx="27" cy="19" r="4" fill="#ffb31f" />
    <circle cx="40" cy="19" r="4" fill="#1e9c8f" /><circle cx="47" cy="30" r="4" fill="#22306b" />
  </Svg>
)

export const Bag = (p: P) => (
  <Svg {...p}>
    <path d="M12 22h40l-3 32H15z" fill="#ff7a8a" fillOpacity={0.5} />
    <path d="M23 26v-8c0-5 4-9 9-9s9 4 9 9v8" />
    <path d="M24 38l5 5 11-11" />
  </Svg>
)

export const MoonMusic = (p: P) => (
  <Svg {...p}>
    <path d="M38 10A20 20 0 1 0 54 42 16 16 0 0 1 38 10z" fill="#ffb31f" />
    <path d="M24 44V26l12-3v17" />
    <circle cx="21" cy="45" r="3.4" fill="#22306b" /><circle cx="33" cy="41" r="3.4" fill="#22306b" />
  </Svg>
)

export const Lotus = (p: P) => (
  <Svg {...p}>
    <path d="M32 46c-6-6-6-20 0-30 6 10 6 24 0 30z" fill="#ff7a8a" fillOpacity={0.6} />
    <path d="M32 46c-10 0-18-8-20-18 9 0 17 6 20 18zM32 46c10 0 18-8 20-18-9 0-17 6-20 18z" fill="#ffd9dd" />
    <path d="M10 50c14 3 30 3 44 0" />
  </Svg>
)

export const Camera = (p: P) => (
  <Svg {...p}>
    <path d="M8 22c0-2 1.5-3.4 3.4-3.4h8.6l4-6h16l4 6h8.6c2 0 3.4 1.4 3.4 3.4v24c0 2-1.4 3.4-3.4 3.4H11.4C9.4 49.4 8 48 8 46z" fill="#1e9c8f" fillOpacity={0.35} />
    <circle cx="32" cy="33" r="9" fill="#fffdf4" /><circle cx="32" cy="33" r="3.4" fill="#22306b" />
    <path d="M47 25h3" />
  </Svg>
)

export const Balloon = (p: P) => (
  <Svg {...p}>
    <path d="M32 40c-9 0-15-8-15-17S24 8 32 8s15 6 15 15-6 17-15 17z" fill="#ffb31f" />
    <path d="M30 40l2 3 2-3M32 43c-4 5 4 8 0 14" />
    <path d="M25 18c1.5-3 4-4.6 6.5-5" stroke="#fffdf4" />
  </Svg>
)

export const Gem = (p: P) => (
  <Svg {...p}>
    <path d="M14 24 23 12h18l9 12-18 28z" fill="#c9ece6" />
    <path d="M14 24h36M23 12l9 40 9-40M27 24l5-12 5 12" />
  </Svg>
)

export const Sun = (p: P) => (
  <Svg {...p}>
    <circle cx="32" cy="32" r="11" fill="#ffb31f" />
    <path d="M32 8v7M32 49v7M8 32h7M49 32h7M15 15l5 5M44 44l5 5M49 15l-5 5M20 44l-5 5" />
  </Svg>
)

export const Cloud = (p: P) => (
  <Svg {...p}>
    <path d="M18 46c-6 0-10-4-10-9s4-9 9.6-9c1.5-7 7-11 13.4-11 7 0 12 5 13 12 6 0 10 4 10 9s-4 8-10 8z" fill="#fffdf4" />
    <path d="M22 54l-2 4M32 54l-2 4M42 54l-2 4" />
  </Svg>
)

export const THEME_ICON: Record<string, (p: P) => React.ReactElement> = {
  adventure: Mountains, history: Fort, nature: Leaf, food: Bowl, art: Palette,
  markets: Bag, nightlife: MoonMusic, wellness: Lotus, photography: Camera,
  quirky: Balloon, hidden_gems: Gem,
}

export const THEME_EMOJI: Record<string, string> = {
  adventure: '🧗', history: '🏛️', nature: '🌿', food: '🍜', art: '🎨', markets: '🛍️',
  nightlife: '🎶', wellness: '🪷', photography: '📸', quirky: '🎈', hidden_gems: '💎',
  sight: '📍', landmark: '🌉', spiritual: '🪔', viewpoint: '🌄', market: '🛍️', museum: '🏛️',
}

/** A wobbly dashed travel line, used as a section divider. */
export function RouteDivider({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 600 40" preserveAspectRatio="none" aria-hidden="true" height={40} width="100%">
      <path d="M4 26c60-20 110 10 170-4s100-18 150 0 120 12 170-6 70-10 100 2" fill="none"
        stroke="#22306b" strokeWidth={2.2} strokeDasharray="7 8" strokeLinecap="round" />
      <circle cx="4" cy="26" r="5" fill="#ff7a8a" stroke="#22306b" strokeWidth={2} />
      <path d="M588 10l8 10-11 4" fill="none" stroke="#22306b" strokeWidth={2.2} strokeLinecap="round" />
    </svg>
  )
}
