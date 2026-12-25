import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement>;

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
      className={className}
      {...props}
    >
      {children}
    </svg>
  );
}

export function StoreIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3.5 9.5 5 4.5h14l1.5 5" />
      <path d="M3.5 9.5a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 2-2.4" />
      <path d="M5 11.5v8h14v-8" />
      <path d="M9.5 19.5v-5h5v5" />
    </Svg>
  );
}

export function DirectMoneyIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.75" />
      <path d="M6.5 9.5h.01" />
      <path d="M17.5 14.5h.01" />
    </Svg>
  );
}

export function CodTruckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M2.5 6.5h11.5v9.5H2.5z" />
      <path d="M14 9.5h4.2l2.8 3.2V16h-7" />
      <circle cx="7" cy="17.5" r="2" />
      <circle cx="17.5" cy="17.5" r="2" />
    </Svg>
  );
}

export function CodCheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.9 7.5-9.5V6L12 3z" />
      <path d="m8.8 12.2 2.2 2.2 4.3-4.4" />
    </Svg>
  );
}

export function BankTransferIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M3 9.5 12 4l9 5.5" />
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
      <path d="M3.5 11.2V4.5h6.7l9.3 9.3a1.5 1.5 0 0 1 0 2.1l-4.6 4.6a1.5 1.5 0 0 1-2.1 0z" />
      <circle cx="7.8" cy="8.2" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function AffiliateUsersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="9" cy="8.5" r="3" />
      <path d="M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5" />
      <circle cx="16.8" cy="9.5" r="2.2" />
      <path d="M16.5 14.5c2 .2 3.5 1.4 4 4" />
    </Svg>
  );
}

export function AnalyticsIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M4 19.5h16" />
      <path d="M7 16v-5" />
      <path d="M12 16V7.5" />
      <path d="M17 16v-8" />
    </Svg>
  );
}

export function DigitalProductIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M6.5 3.5h7.5L18.5 8v12.5h-12z" />
      <path d="M14 3.5V8h4.5" />
      <path d="M9.5 13.5h5" />
      <path d="M9.5 16.5h3.5" />
    </Svg>
  );
}

export function BoxParcelIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M12 3 4 7.3v9.4L12 21l8-4.3V7.3L12 3z" />
      <path d="M4 7.3 12 11.6l8-4.3" />
      <path d="M12 11.6V21" />
    </Svg>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </Svg>
  );
}

export function CheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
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
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m4.5 7 7.5 5.5L19.5 7" />
    </Svg>
  );
}

export function ChatIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path d="M5 19.5 6.4 16A7.8 7.8 0 1 1 12 19.5a8 8 0 0 1-3.3-.7z" />
      <path d="M9.5 11.5h5" />
      <path d="M9.5 14h3" />
    </Svg>
  );
}
