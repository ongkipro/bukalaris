import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import { LEGAL_NAV } from "./site-config";

/** The terms and the privacy policy on the platform host, for the hosts that do not serve them (login, checkout). */
export function LegalLinks() {
  const { platformOrigin } = surfaceOriginsFromEnv(process.env);
  return (
    <p className="flex flex-wrap gap-x-4">
      {LEGAL_NAV.slice(0, 2).map((item) => (
        <a key={item.href} href={`${platformOrigin}${item.href}`} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline sm:min-h-7">
          {item.label}
        </a>
      ))}
    </p>
  );
}
