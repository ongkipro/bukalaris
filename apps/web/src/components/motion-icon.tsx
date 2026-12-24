/* Our own drawings (D-88 item 4: an icon has a job). At rest a two-tone line icon; one part makes a single short movement while the row, tile or
   button around it (class `micon-host`) is pointed at or focused. The movements are in globals.css, "Moving icons". */
const TONE = { fill: "currentColor", fillOpacity: 0.16 } as const;
const DOT = { fill: "currentColor", stroke: "none" } as const;
const CUBE_TOP = "M12 3.8 19.5 8 12 12.2 4.5 8 12 3.8Z";

const DRAWINGS = {
  home: (
    <>
      <path {...TONE} stroke="none" d="M5 10.2V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-8.8l-7-5.7-7 5.7Z" />
      <path d="M3 11.2 12 4l9 7.2M5 9.8V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V9.8" />
      <path className="micon-door" d="M9.5 20.5v-5.75a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5.75" />
    </>
  ),
  orders: (
    <>
      <path {...TONE} d="M5.5 8.5h13l1 10.5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19l1-10.5Z" />
      <path className="micon-handle" d="M8.5 8.5V6.75a3.5 3.5 0 0 1 7 0V8.5" />
    </>
  ),
  products: (
    <>
      <path d="M4.5 8v8l7.5 4.2 7.5-4.2V8M12 12.2v8M4.5 8l7.5 4.2L19.5 8" />
      <path {...TONE} className="micon-lid" d={CUBE_TOP} />
    </>
  ),
  customers: (
    <>
      <path {...TONE} stroke="none" d="M3 19.5a6 6 0 0 1 12 0Z" />
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 19.5a6 6 0 0 1 12 0" />
      <path className="micon-second" d="M15.2 4.9a3.5 3.5 0 0 1 0 6.2M17.6 14.3a6 6 0 0 1 3.4 5.2" />
    </>
  ),
  promo: (
    <>
      <path {...TONE} stroke="none" d="M14.8 6H4.5A1.5 1.5 0 0 0 3 7.5v2.6a1.9 1.9 0 0 1 0 3.8v2.6A1.5 1.5 0 0 0 4.5 18h10.3V6Z" />
      <path d="M14.8 6H4.5A1.5 1.5 0 0 0 3 7.5v2.6a1.9 1.9 0 0 1 0 3.8v2.6A1.5 1.5 0 0 0 4.5 18h10.3M14.8 9.4v1.2M14.8 13.4v1.2" />
      <path className="micon-stub" d="M14.8 6h4.7A1.5 1.5 0 0 1 21 7.5v2.6a1.9 1.9 0 0 0 0 3.8v2.6a1.5 1.5 0 0 1-1.5 1.5h-4.7" />
    </>
  ),
  finance: (
    <>
      <circle className="micon-coin" cx="11.5" cy="5.8" r="2.3" />
      <path {...TONE} d="M3.5 10.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-12a2 2 0 0 1-2-2v-7Z" />
      <path d="M19.5 12h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1Z" />
    </>
  ),
  analytics: (
    <>
      <path d="M3 20h18" />
      <rect {...TONE} className="micon-bar" x="4" y="13" width="3.8" height="7" rx="0.8" />
      <rect {...TONE} className="micon-bar micon-2" x="10.1" y="8.5" width="3.8" height="11.5" rx="0.8" />
      <rect {...TONE} className="micon-bar micon-3" x="16.2" y="4" width="3.8" height="16" rx="0.8" />
    </>
  ),
  marketing: (
    <>
      <g className="micon-horn">
        <path {...TONE} d="M5.5 9.5h2.2l7-4v13l-7-4H5.5a2 2 0 0 1-2-2v-1a2 2 0 0 1 2-2Z" />
        <path d="m7 14.5 1.4 4.2a1.1 1.1 0 0 0 2.1-.6L9.4 15" />
      </g>
      <path className="micon-wave" d="M17.6 9.6a3.5 3.5 0 0 1 0 4.8" />
      <path className="micon-wave micon-2" d="M19.8 7.5a6.5 6.5 0 0 1 0 9" />
    </>
  ),
  theme: (
    <>
      <path {...TONE} d="M12 3.5a8.5 8.5 0 1 0 0 17h1.2a2.3 2.3 0 0 0 1.8-3.8 1.8 1.8 0 0 1 1.4-2.9h1.3a2.8 2.8 0 0 0 2.8-2.8A7.8 7.8 0 0 0 12 3.5Z" />
      <circle {...DOT} className="micon-dot" cx="7.6" cy="12.2" r="1.15" />
      <circle {...DOT} className="micon-dot micon-2" cx="9.8" cy="8.2" r="1.15" />
      <circle {...DOT} className="micon-dot micon-3" cx="14.5" cy="8.2" r="1.15" />
    </>
  ),
  pages: (
    <>
      <path {...TONE} d="M6.5 3.5H14l5 5V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V5a1.5 1.5 0 0 1 1.5-1.5Z" />
      <path d="M14 3.5v5h5" />
      <path className="micon-draw" pathLength={100} d="M8.5 12.5h7" />
      <path className="micon-draw micon-2" pathLength={100} d="M8.5 16.3h4.5" />
    </>
  ),
  navigation: (
    <>
      <path d="M8.5 5H20" />
      <path className="micon-draw" pathLength={100} d="M4 5v5a2 2 0 0 0 2 2h2.5M13 12h7" />
      <path className="micon-draw micon-2" pathLength={100} d="M4 5v12a2 2 0 0 0 2 2h2.5M13 19h7" />
    </>
  ),
  images: (
    <>
      <rect {...TONE} x="3.5" y="4.5" width="17" height="15" rx="2" />
      <circle {...DOT} cx="8.6" cy="9.4" r="1.15" />
      <path className="micon-draw" pathLength={100} d="m4 17 4.8-4.4 3.2 2.9 3.6-4 4.6 4.8" />
    </>
  ),
  plugin: (
    <>
      <path className="micon-pins" d="M9 8V3.5M15 8V3.5" />
      <path {...TONE} d="M6 8h12v4a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5V8Z" />
      <path d="M12 17v3.8" />
    </>
  ),
  help: (
    <>
      <circle {...TONE} cx="12" cy="12" r="8.5" />
      <g className="micon-nod">
        <path d="M9.4 9.5a2.7 2.7 0 0 1 5.2.9c0 1.7-2.6 2.1-2.6 3.5" />
        <circle {...DOT} cx="12" cy="16.8" r="0.95" />
      </g>
    </>
  ),
  settings: (
    <path
      {...TONE}
      className="micon-gear"
      fillRule="evenodd"
      d="m9.99 5.82.5-2.39h3.02l.5 2.39 2.34 1.35 2.31-.76 1.52 2.61-1.82 1.63v2.7l1.82 1.63-1.52 2.61-2.31-.76-2.34 1.35-.5 2.39h-3.02l-.5-2.39-2.34-1.35-2.31.76-1.52-2.61 1.82-1.63v-2.7L3.82 9.02l1.52-2.61 2.31.76 2.34-1.35ZM14.8 12a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0Z"
    />
  ),
  payment: (
    <g className="micon-slide">
      <rect {...TONE} x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M3 10h18M7 14.2h3.5" />
    </g>
  ),
  store: (
    <>
      <path d="M5 11v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8M10 20v-4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V20" />
      <path {...TONE} className="micon-awning" d="M4.8 4.5h14.4L21 9a2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0 2.25 2.25 0 0 1-4.5 0A2.25 2.25 0 0 1 3 9l1.8-4.5Z" />
    </>
  ),
  plus: <path className="micon-turn" d="M12 5.5v13M5.5 12h13" />,
  affiliate: (
    <g transform="rotate(-45 12 12)">
      <path className="micon-near" d="M10 8H7a4 4 0 0 0 0 8h3" />
      <path className="micon-far" d="M14 8h3a4 4 0 0 1 0 8h-3" />
      <path d="M9 12h6" />
    </g>
  ),
  approval: (
    <>
      <path {...TONE} d="M6 3.8h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5.3A1.5 1.5 0 0 1 6 3.8Z" />
      <path className="micon-draw" pathLength="100" d="m8.2 13.2 2.4 2.4 4.6-5" />
    </>
  ),
  case: (
    <>
      <path {...TONE} d="M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2.2h8A1.5 1.5 0 0 1 20.5 9.2V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V7Z" />
      <path className="micon-wave" d="M8 12h8M8 15.5h5" />
    </>
  ),
  security: (
    <>
      <path {...TONE} d="M12 3.5 4.8 6.4v5.3c0 4.6 3.1 7.6 7.2 8.8 4.1-1.2 7.2-4.2 7.2-8.8V6.4L12 3.5Z" />
      <path className="micon-draw" pathLength={100} d="m8.8 12.1 2.2 2.2 4.4-4.5" />
    </>
  ),
  jobs: (
    <g className="micon-half">
      <path d="M5 9.5a7.45 7.45 0 0 1 14 0M19 5.8v3.7h-3.7M19 14.5a7.45 7.45 0 0 1-14 0M5 18.2v-3.7h3.7" />
    </g>
  ),
} as const;

export type MotionIconName = keyof typeof DRAWINGS;

export const MotionIcon = ({ name, className }: { name: MotionIconName; className?: string }) => (
  <svg aria-hidden width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" data-micon={name} className={className}>
    {DRAWINGS[name]}
  </svg>
);
