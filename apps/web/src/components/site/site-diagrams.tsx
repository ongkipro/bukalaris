import {
  AnalyticsIcon,
  BankTransferIcon,
  BoxParcelIcon,
  CodCheckIcon,
  CodTruckIcon,
  DirectMoneyIcon,
  PromoTagIcon,
  StoreIcon,
} from "./icons";

/** Animated direct-flow connector arrow (finite <= 3.4 s play, replays on parent hover/focus/tap). */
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

/** Animated 4-station COD lifecycle visual for /fitur/pengiriman-cod (CSS/SVG only, complete without JS). */
export function CodLifecycleTrack() {
  const stations = [
    { label: "HP Pembeli", sub: "Cek ongkir", icon: StoreIcon },
    { label: "Seller Admin", sub: "Konfirmasi COD", icon: CodCheckIcon },
    { label: "Kurir Dito", sub: "Antar & terima tunai", icon: CodTruckIcon },
    { label: "Akun Mengantar", sub: "Uang masuk akunmu", icon: DirectMoneyIcon },
  ] as const;

  return (
    <div
      className="site-flow-host rounded-2xl bg-white p-4 shadow-xs sm:p-6"
      aria-label="Alur perjalanan pesanan COD dari HP pembeli ke seller, kurir, hingga pencairan dana"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-bold text-foreground">Perjalanan satu pesanan COD</p>
        <span className="text-xs font-semibold text-(--success)">Potongan Bukalaris 0%</span>
      </div>

      {/* Desktop SVG route rail aligned directly to the 4 column centers (125, 375, 625, 875 / 1000) */}
      <div className="hidden md:block">
        <svg viewBox="0 0 1000 34" aria-hidden="true" className="mb-2.5 block h-9 w-full text-primary">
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

      <ol className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-3">
        {stations.map((st, idx) => {
          const Icon = st.icon;
          return (
            <li
              key={st.label}
              className="site-icon-host flex flex-col gap-1.5 rounded-xl bg-canvas/70 p-3 transition-colors hover:bg-(--accent)/75 sm:flex-row sm:items-start sm:gap-2.5"
            >
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-white text-primary shadow-2xs">
                <Icon className="size-4" />
              </span>
              <div className="min-w-0">
                <span className="block text-xs font-bold text-primary tabular-nums">0{idx + 1}</span>
                <span className="block text-sm leading-snug font-semibold text-foreground">{st.label}</span>
                <span className="block text-xs leading-snug text-muted-foreground">{st.sub}</span>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Compact ecosystem diagram for /fitur hero showing all modules connected around one flat-rate store. */
export function FiturEcosystemVisual() {
  const nodes = [
    { icon: StoreIcon, label: "Etalase & 3 tema", sub: "namatoko.bukalaris.id" },
    { icon: PromoTagIcon, label: "Promo & landing page", sub: "Voucher, flash sale, piksel" },
    { icon: BankTransferIcon, label: "Transfer langsung", sub: "Ke rekening tokomu" },
    { icon: BoxParcelIcon, label: "Pengiriman & COD", sub: "Akun Mengantar sendiri" },
    { icon: AnalyticsIcon, label: "Analitik & afiliasi", sub: "Laporan & peran staf" },
  ] as const;

  return (
    <div
      className="site-flow-host grid gap-3 rounded-2xl bg-white p-4 shadow-xs sm:gap-4 sm:p-6"
      aria-label="Ringkasan alur toko online Bukalaris dalam satu paket"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex items-center gap-2 text-primary">
          <StoreIcon className="size-5" />
          <span className="text-sm font-bold text-foreground">Satu toko, semua alur terhubung</span>
        </div>
        <span className="rounded-full bg-(--accent) px-2.5 py-0.5 text-xs font-semibold text-(--accent-foreground)">
          Tanpa biaya per fitur
        </span>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 sm:gap-2.5">
        {nodes.map((node, idx) => {
          const Icon = node.icon;
          const isWide = idx === nodes.length - 1;
          return (
            <div
              key={node.label}
              className={
                isWide
                  ? "site-icon-host flex items-center gap-2.5 rounded-xl bg-canvas/75 px-3 py-2.5 transition-colors hover:bg-(--accent)/70 sm:col-span-2 sm:gap-3 sm:px-3.5 sm:py-3"
                  : "site-icon-host flex items-center gap-2.5 rounded-xl bg-canvas/75 px-3 py-2.5 transition-colors hover:bg-(--accent)/70 sm:gap-3 sm:px-3.5 sm:py-3"
              }
            >
              <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-2xs sm:size-9">
                <Icon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{node.label}</p>
                <p className="truncate text-xs text-muted-foreground">{node.sub}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--success-soft) px-3.5 py-2 text-xs font-semibold text-(--success)">
        <span>Hasil jualan masuk langsung ke penjual</span>
        <span className="tabular-nums">Potongan 0%</span>
      </div>
    </div>
  );
}
