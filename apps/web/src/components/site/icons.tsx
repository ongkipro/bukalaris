import { cn } from "cn";
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

const TONE = { fill: "currentColor", fillOpacity: 0.14 } as const;
const DOT = { fill: "currentColor", stroke: "none" } as const;

function Svg({ className = "size-5", children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-site-icon=""
      className={cn("shrink-0 overflow-visible", className)}
      {...props}
    >
      {children}
    </svg>
  );
}

export function StoreIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 11.2v8.3h14v-8.3" />
      <path className="site-ico-door" d="M9.5 19.5v-5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v5" />
      <path
        {...TONE}
        className="site-ico-awning"
        d="M3.5 9.2 5 4.5h14l1.5 4.7a2.25 2.25 0 0 1-4.25.55 2.25 2.25 0 0 1-4.25 0 2.25 2.25 0 0 1-4.25 0 2.25 2.25 0 0 1-4.25-.55Z"
      />
    </Svg>
  );
}

export function DirectMoneyIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect {...TONE} x="3" y="6" width="18" height="12" rx="2" />
      <circle className="site-ico-coin" cx="12" cy="12" r="2.75" />
      <circle {...DOT} cx="6.5" cy="9.5" r="0.9" />
      <circle {...DOT} cx="17.5" cy="14.5" r="0.9" />
    </Svg>
  );
}

export function CodTruckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <g className="site-ico-drive">
        <path {...TONE} d="M2.5 6.5h11.5v9.5H2.5z" />
        <path d="M14 9.5h4.2l2.8 3.2V16h-7" />
        <circle cx="7" cy="17.5" r="2" />
        <circle cx="17.5" cy="17.5" r="2" />
      </g>
    </Svg>
  );
}

export function CodCheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path {...TONE} d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6L12 3z" />
      <path className="site-ico-draw" pathLength={100} d="m8.8 12.2 2.2 2.2 4.3-4.4" />
    </Svg>
  );
}

export function BankTransferIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path {...TONE} className="site-ico-lift" d="M3 9.5 12 4l9 5.5H3Z" />
      <path d="M4.5 18.5h15" />
      <path d="M6.5 10v8.5" />
      <path d="M10.2 10v8.5" />
      <path d="M13.8 10v8.5" />
      <path d="M17.5 10v8.5" />
    </Svg>
  );
}

export function PromoTagIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <g className="site-ico-swing">
        <path
          {...TONE}
          d="M3.5 11.2V4.5h6.7l9.3 9.3a1.5 1.5 0 0 1 0 2.1l-4.6 4.6a1.5 1.5 0 0 1-2.1 0z"
        />
        <circle {...DOT} cx="7.8" cy="8.2" r="1.15" />
      </g>
    </Svg>
  );
}

export function AffiliateUsersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path {...TONE} stroke="none" d="M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5Z" />
      <circle cx="9" cy="8.5" r="3" />
      <path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
      <g className="site-ico-enter">
        <circle cx="16.8" cy="9.5" r="2.2" />
        <path d="M16.5 14.5c2 .2 3.5 1.4 4 4" />
      </g>
    </Svg>
  );
}

export function AnalyticsIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 19.5h17" />
      <rect {...TONE} className="site-ico-bar" x="5.2" y="12.5" width="3.2" height="7" rx="0.7" />
      <rect {...TONE} className="site-ico-bar site-ico-d2" x="10.4" y="8" width="3.2" height="11.5" rx="0.7" />
      <rect {...TONE} className="site-ico-bar site-ico-d3" x="15.6" y="5" width="3.2" height="14.5" rx="0.7" />
    </Svg>
  );
}

export function DigitalProductIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path {...TONE} d="M6.5 3.5h7.5L18.5 8v12.5h-12z" />
      <path d="M14 3.5V8h4.5" />
      <path className="site-ico-draw" pathLength={100} d="M9.5 13.5h5" />
      <path className="site-ico-draw site-ico-d2" pathLength={100} d="M9.5 16.5h3.5" />
    </Svg>
  );
}

export function BoxParcelIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7.3v9.4L12 21l8-4.3V7.3" />
      <path d="M12 11.6V21" />
      <path {...TONE} className="site-ico-lift" d="M12 3 4 7.3l8 4.3 8-4.3L12 3z" />
    </Svg>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <g className="site-ico-nudge">
        <path d="M5 12h14" />
        <path d="m13 6 6 6-6 6" />
      </g>
    </Svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path className="site-ico-draw" pathLength={100} d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </Svg>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 6 18 18" />
      <path d="M18 6 6 18" />
    </Svg>
  );
}

export function MailIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect {...TONE} x="3" y="5.5" width="18" height="13" rx="2" />
      <path className="site-ico-flap" d="m4.5 7 7.5 5.5L19.5 7" />
    </Svg>
  );
}

export function ChatIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path {...TONE} d="M5 19.5 6.4 16A7.8 7.8 0 1 1 12 19.5a8 8 0 0 1-3.3-.7z" />
      <path className="site-ico-draw" pathLength={100} d="M9.2 11.2h5.6" />
      <path className="site-ico-draw site-ico-d2" pathLength={100} d="M9.2 14h3.5" />
    </Svg>
  );
}

export function FashionIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        {...TONE}
        className="site-ico-lift"
        d="M8.5 5.5 5 7.5l2 3.2 1.5-.7V19h7v-9l1.5.7 2-3.2-3.5-2a3.5 3.5 0 0 1-7 0Z"
      />
    </Svg>
  );
}

export function FoodIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path {...TONE} d="M6.5 9.5h11a1.5 1.5 0 0 1 1.5 1.5v6.5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V11a1.5 1.5 0 0 1 1.5-1.5Z" />
      <path className="site-ico-lift" d="M8 6.5h8a1 1 0 0 1 1 1v2H7v-2a1 1 0 0 1 1-1Z" />
      <circle {...DOT} cx="10" cy="14" r="1" />
      <circle {...DOT} cx="14" cy="15.2" r="1" />
    </Svg>
  );
}

export function SkincareIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path {...TONE} d="M8.5 10.5h7a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 18.5V12a1.5 1.5 0 0 1 1.5-1.5Z" />
      <path className="site-ico-lift" d="M10.5 7h3v3.5h-3zM12 4.5V7" />
      <path className="site-ico-draw" pathLength={100} d="M10 15h4" />
    </Svg>
  );
}

export function LabelPrintIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6 8V4.5h12V8" />
      <rect {...TONE} x="4" y="8" width="16" height="7" rx="1.5" />
      <path className="site-ico-coin" d="M7.5 13h9v6.5h-9z" />
      <path d="M9.5 16h5" />
    </Svg>
  );
}

export function LinkShareIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path className="site-ico-nudge" d="M14 5.5h4.5V10M18.5 5.5 11.5 12.5" />
      <path {...TONE} d="M10.5 7H6.5A1.5 1.5 0 0 0 5 8.5v9A1.5 1.5 0 0 0 6.5 19h9a1.5 1.5 0 0 0 1.5-1.5v-4" />
    </Svg>
  );
}

export function LayoutGridIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect {...TONE} className="site-ico-lift" x="4" y="4.5" width="7" height="6.5" rx="1.2" />
      <rect x="13" y="4.5" width="7" height="6.5" rx="1.2" />
      <rect x="4" y="13" width="7" height="6.5" rx="1.2" />
      <rect {...TONE} x="13" y="13" width="7" height="6.5" rx="1.2" />
    </Svg>
  );
}

export function CalendarPlanIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect {...TONE} x="4" y="6" width="16" height="14" rx="2" />
      <path d="M4 10.5h16" />
      <path className="site-ico-lift" d="M8.5 3.5v4M15.5 3.5v4" />
      <path className="site-ico-draw" pathLength={100} d="m9 15 2 2 4-4" />
    </Svg>
  );
}

export function CompassHonestIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle {...TONE} cx="12" cy="12" r="8.5" />
      <path className="site-ico-swing" d="m15.5 8.5-2.2 5.3-5.3 2.2 2.2-5.3 5.3-2.2Z" />
    </Svg>
  );
}
