/**
 * Icone "disegnate a mano": tratto spesso e arrotondato, linee un po' storte apposta.
 * Usano currentColor, così prendono il colore del contesto.
 */
import type { ReactNode } from 'react'

const Svg = ({ children, size = 24 }: { children: ReactNode; size?: number }) => (
  <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
)

export const IconJar = (p: { size?: number }) => <Svg {...p}><path d="M8.2 3.2h7.7" /><path d="M7.4 6.1c-.2-1 .3-2 1.3-2.1l6.8.1c1 .1 1.4 1 1.2 2" /><path d="M7.2 6.3c-1.8 1-2.7 2.7-2.6 4.6l.3 7.6c.1 1.6 1.4 2.6 3 2.6h8.3c1.6 0 2.8-1.1 2.9-2.7l.2-7.6c0-1.9-1-3.5-2.8-4.5z" /><path d="M8.5 13.1c2.2.5 4.7.5 7-.1" /></Svg>
export const IconCalendar = (p: { size?: number }) => <Svg {...p}><path d="M4.3 7.2c0-1.6 1.1-2.5 2.6-2.6l10.4-.1c1.4 0 2.4 1 2.4 2.5l.1 10.6c0 1.6-1 2.6-2.6 2.6H7c-1.5 0-2.6-1-2.6-2.6z" /><path d="M8.3 2.8v3.4M15.6 2.7v3.5M4.5 9.6l15.1-.2" /><path d="M8.6 13.6l.1.1M12.1 13.5l.1.1M15.5 13.6l.1.1M8.7 16.9l.1.1M12 16.8l.1.1" strokeWidth="2.8" /></Svg>
export const IconCamera = (p: { size?: number }) => <Svg {...p}><path d="M3.6 9c0-1.5 1-2.6 2.5-2.6h1.6l1.5-2.2c.2-.3.6-.5 1-.5h3.7c.4 0 .8.2 1 .5l1.4 2.2h1.8c1.5 0 2.5 1.1 2.5 2.5l-.1 8.3c0 1.4-1.1 2.5-2.5 2.5H6.1c-1.4 0-2.5-1.1-2.5-2.5z" /><circle cx="12" cy="13" r="3.6" /></Svg>
export const IconHome = (p: { size?: number }) => <Svg {...p}><path d="M4 10.6l7.6-6.3c.3-.2.7-.2 1 0l7.4 6.4" /><path d="M6 9.3l.1 9.4c0 .9.7 1.5 1.5 1.5h8.9c.8 0 1.5-.7 1.5-1.5l-.1-9.3" /><path d="M10 20.1v-4.6c0-.8.6-1.4 1.4-1.4h1.3c.8 0 1.3.6 1.3 1.4v4.5" /></Svg>
export const IconFridge = (p: { size?: number }) => <Svg {...p}><path d="M6.2 4.6c0-1.1.8-1.9 1.9-1.9l7.9.1c1 0 1.8.8 1.8 1.9l-.1 14.8c0 1.1-.8 1.9-1.9 1.9H8c-1 0-1.8-.8-1.8-1.9z" /><path d="M6.3 9.4l11.4-.1M9.2 5.4v1.8M9.2 11.6v3" /></Svg>
export const IconShelf = (p: { size?: number }) => <Svg {...p}><path d="M3.5 20.4h17M3.6 13.2l16.9-.1M5 13.1V20.3M19 13.2v7.1" /><path d="M6.6 13.1v-3.4c0-.6.4-1 1-1h1.5c.6 0 1 .4 1 1v3.4" /><path d="M11.6 13.1l.1-6.1c0-.5.3-.8.8-.8h.9c.5 0 .8.4.8.8v6.1M12.2 6.1V4.6h1.2v1.5" /><path d="M15.7 13.1c0-1.6.9-2.6 1.6-2.6s1.6 1 1.5 2.6" /></Svg>
export const IconSnow = (p: { size?: number }) => <Svg {...p}><path d="M12 2.8v18.3M4 7.4l16 9.3M20.1 7.3l-16 9.4" /><path d="M9.6 4.3l2.4 2.2 2.3-2.3M9.6 19.7l2.4-2.2 2.4 2.2M4.2 10.6l3.1-.9-.7-3.2M19.8 13.4l-3.1.9.8 3.1M17.5 6.6l-.8 3.1 3.1.9M6.6 17.4l.7-3.1-3.1-.9" /></Svg>
export const IconAll = (p: { size?: number }) => <Svg {...p}><rect x="3.6" y="3.7" width="7.2" height="7.1" rx="2.2" /><rect x="13.3" y="3.6" width="7.1" height="7.2" rx="2.2" /><rect x="3.5" y="13.4" width="7.3" height="7" rx="2.2" /><rect x="13.2" y="13.3" width="7.2" height="7.1" rx="2.2" /></Svg>
export const IconSliders = (p: { size?: number }) => <Svg {...p}><path d="M4 6.6h9.2M17.8 6.5H20M4.1 12.1h2.6M11.3 12h8.7M4 17.6h7.6M16.1 17.5H20" /><circle cx="15.5" cy="6.6" r="2.3" /><circle cx="9" cy="12" r="2.3" /><circle cx="13.9" cy="17.5" r="2.3" /></Svg>
export const IconPlus = (p: { size?: number }) => <Svg {...p}><path d="M12.1 4.8l-.1 14.4M4.8 12l14.4.1" /></Svg>
export const IconMinus = (p: { size?: number }) => <Svg {...p}><path d="M5.2 12.1l13.6-.1" /></Svg>
export const IconCheck = (p: { size?: number }) => <Svg {...p}><path d="M4.8 12.6l4.6 4.3 9.8-10.1" /></Svg>
export const IconTrash = (p: { size?: number }) => <Svg {...p}><path d="M4.6 6.8l14.8-.1M9.4 6.6l.4-2c.1-.5.5-.8 1-.8h2.5c.5 0 .9.3 1 .8l.3 2" /><path d="M6.4 6.9l.9 11.8c.1 1 .9 1.6 1.8 1.6h5.8c1 0 1.7-.7 1.8-1.6l.8-11.8" /></Svg>
export const IconSearch = (p: { size?: number }) => <Svg {...p}><circle cx="10.6" cy="10.5" r="6.1" /><path d="M15.2 15.3l4.7 4.6" /></Svg>
export const IconThaw = (p: { size?: number }) => <Svg {...p}><path d="M12 3.2c2.6 3.4 5.4 6.6 5.4 10.1a5.4 5.4 0 0 1-10.8 0c0-3.5 2.8-6.7 5.4-10.1z" /><path d="M9.6 14.2c.2 1.3 1.1 2.2 2.4 2.4" /></Svg>
export const IconList = (p: { size?: number }) => <Svg {...p}><path d="M9.4 6.3l10.3-.1M9.5 12.1h10.2M9.4 17.8l10.3.1" /><path d="M4.2 6.4l1.1 1.1 2-2.2M4.2 12.2l1.1 1.1 2-2.2" /><circle cx="5.4" cy="17.9" r="1.3" /></Svg>
