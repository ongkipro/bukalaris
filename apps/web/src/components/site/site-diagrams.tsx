import {
  CodCheckIcon,
  CodTruckIcon,
  DirectMoneyIcon,
  StoreIcon,
} from "./icons";

/** Interaction-triggered direct-flow connector arrow (idle on initial load, animates on hover/focus/tap). */
export function AnimatedFlowArrow({
  tone = "primary",
  verticalOnMobile = true,
}: {
  tone?: "primary" | "success";
  verticalOnMobile?: boolean;
}) {
  const strokeClass = tone === "success" ? "text-(--success)" : "text-primary";
  return (
    <svg
      viewBox="0 0 56 20"
      aria-hidden="true"
      className={
        verticalOnMobile
          ? `h-5 w-12 shrink-0 rotate-90 sm:w-14 sm:rotate-0 ${strokeClass}`
          : `h-5 w-12 shrink-0 sm:w-14 ${strokeClass}`
      }
    >
      <path
        d="M4 10h42"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.28"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M4 10h42"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        className="site-flow-dash site-flow-dash-run"
      />
      <path
        d="m40 4.5 6.5 5.5-6.5 5.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="10" r="3.4" fill="currentColor" className="site-flow-pulse-sm" />
    </svg>
  );
}

/** Unboxed 4-station COD lifecycle rail for /fitur/pengiriman-cod (CSS/SVG only, complete without JS). */
export function CodLifecycleTrack() {
  const stations = [
    { label: "HP Pembeli", sub: "Cek ongkir", icon: StoreIcon },
    { label: "Seller Admin", sub: "Konfirmasi COD", icon: CodCheckIcon },
    { label: "Kurir Dito", sub: "Antar & terima tunai", icon: CodTruckIcon },
    { label: "Akun kurirmu", sub: "Uang masuk akunmu", icon: DirectMoneyIcon },
  ] as const;

  return (
    <div
      className="site-flow-host grid gap-4"
      aria-label="Alur perjalanan pesanan COD dari HP pembeli ke seller, kurir, hingga pencairan dana"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-900">Perjalanan satu pesanan COD</p>
        <span className="text-xs font-semibold text-(--success)">Potongan Bukalaris 0%</span>
      </div>

      {/* Desktop SVG route rail aligned directly to the 4 column centers (125, 375, 625, 875 / 1000) */}
      <div className="hidden md:block">
        <svg viewBox="0 0 1000 34" aria-hidden="true" className="block h-9 w-full text-primary">
          <line x1="125" y1="17" x2="875" y2="17" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" strokeLinecap="round" />
          <line
            x1="125"
            y1="17"
            x2="875"
            y2="17"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            className="site-flow-dash site-flow-dash-run"
          />
          {[125, 375, 625, 875].map((cx) => (
            <circle key={cx} cx={cx} cy="17" r="7" fill="#ffffff" stroke="currentColor" strokeWidth="3" />
          ))}
          <g className="site-flow-pulse-lg">
            <rect x="114" y="6" width="22" height="22" rx="6" fill="currentColor" />
            <path d="M120 17h10m-4-4 4 4-4 4" fill="none" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </svg>
      </div>

      <ol className="grid grid-cols-2 gap-4 md:grid-cols-4 md:gap-6">
        {stations.map((st, idx) => {
          const Icon = st.icon;
          return (
            <li
              key={st.label}
              className="site-icon-host flex items-start gap-2.5"
            >
              <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-2xs">
                <Icon className="size-4.5" />
              </span>
              <div className="min-w-0">
                <span className="block text-xs font-bold text-primary tabular-nums">0{idx + 1}</span>
                <span className="block text-sm leading-snug font-semibold text-slate-900">{st.label}</span>
                <span className="block text-xs leading-snug text-muted-foreground">{st.sub}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
