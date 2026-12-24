import { BackTo, DateRange } from "@/components/date-range";
import { FilterTabs } from "@/components/filter-tabs";
import { Notice } from "@/components/notice";
import { PageHeader } from "@/components/page-header";
import { Streamed } from "@/components/route-loading";
import { buttonVariants } from "@/components/ui/button";
import { sellerScope } from "@/lib/context";
import { parsePage } from "@/lib/paging";
import { CUSTOM_RANGE_MAX_DAYS } from "@bukalaris/db";
import { DownloadIcon } from "lucide-react";
import { Customers } from "./customers";
import { Overview } from "./overview";
import { parseOnly, parseSort, Products } from "./products";
import { Promotions } from "./promotions";
import { basis, PERIODS, readShown, SECTIONS, shownQuery } from "./range.mts";
import { Shipping } from "./shipping";
import { parseSourceSort, Visitors } from "./visitors";

export const metadata = { title: "Analitik — Bukalaris" };
const PATH = "/seller/analytics";

/**
 * Seller analytics (T-167, T-180, D-96): six parts in the address (`?bagian=`), each loading only its own figures, for one period that stays when the part
 * changes. Every figure comes from `insights.ts` or `analytics.ts`; test orders never count.
 */
export default async function AnalyticsPage({ searchParams }: PageProps<"/seller/analytics">) {
  const sp = await searchParams;
  const now = new Date();
  const shown = readShown(sp, now);
  const scope = await sellerScope();
  const part = { scope, shown, now };
  const sections = {
    ringkasan: () => Overview(part),
    produk: () => Products({ ...part, sort: parseSort(sp.urut), only: parseOnly(sp.tampil), page: parsePage(sp.page) }),
    pengunjung: () => Visitors({ ...part, sort: parseSourceSort(sp.urut) }),
    pelanggan: () => Customers(part),
    pengiriman: () => Shipping(part),
    promosi: () => Promotions(part),
  };

  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Analitik"
        action={
          <a href={`${PATH}/export${shownQuery(shown)}`} className={buttonVariants({ variant: "outline" })} data-testid="analytics-export">
            <DownloadIcon data-icon="inline-start" aria-hidden />
            Unduh CSV
          </a>
        }
      />
      <Notice error={sp.error} alert={shown.error} />
      <FilterTabs label="Bagian analitik" current={shown.section} items={SECTIONS.map((s) => ({ ...s, href: `${PATH}${shownQuery(shown, { section: s.value })}` }))} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <DateRange
          action={PATH}
          current={shown.period}
          presets={PERIODS.map((p) => ({ ...p, href: `${PATH}${shownQuery(shown, { period: p.value })}` }))}
          from={shown.fromDay}
          to={shown.toDay}
          today={shown.today}
          maxDays={CUSTOM_RANGE_MAX_DAYS}
          keep={shown.section === "ringkasan" ? [] : [["bagian", shown.section]]}
        />
        {shown.back && <BackTo href={`${PATH}?${shown.section === "ringkasan" ? "" : `bagian=${shown.section}&`}${shown.back.query}`} label={shown.back.label} />}
        <p className="text-sm text-muted-foreground tabular-nums sm:ml-auto" data-testid="analytics-basis">{basis(shown, now).join(" · ")}</p>
      </div>

      <Streamed shape="dashboard">{sections[shown.section]()}</Streamed>
    </section>
  );
}
