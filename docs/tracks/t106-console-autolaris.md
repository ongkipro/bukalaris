# Track Report — Owner Console AutoLaris Controls UI (`SA-35`, T-106 follow-up)

Branch `task/t106-console-autolaris` (PR #40). Scope: complete the Owner console UI follow-up noted in `T-106`/`T-107` on `SA-35` (`/admin/settings/providers`) over the existing DB services in `packages/db/src/payments/seller.ts`.

## What changed

- `packages/db/src/ops/capabilities-bootstrap.ts`: added `providers.manage` to `LOCAL_SEED_OPERATOR_CAPABILITIES` so the local seed operator can exercise `SA-35` management forms alongside `providers.read`.
- `apps/web/src/app/(operator)/admin/settings/providers/actions.ts`: five console-gated (`consoleActionOp("/admin/settings/providers", "providers.manage")`), CSRF-verified (`requirePortalCsrf`) server actions:
  - `setChannelLockAction` -> `setPaymentChannelLock`
  - `publishFeeRateAction` -> `publishPaymentFeeRates`
  - `recordAutoLarisSandboxPassAction` -> `recordAutoLarisSandboxPass`
  - `requestAutoLarisProductionAction` -> `requestAutoLarisProduction`
  - `setAutoLarisProductionAction` -> `setAutoLarisProduction`
- `apps/web/src/app/(operator)/admin/settings/providers/page.tsx`: extended `SA-35` alongside existing provider health and read-only live gates with capability-gated (`providers.manage`) sections for:
  1. AutoLaris seller-key production switch (`Terbuka`/`Tertutup`), recorded sandbox pass evidence (WIB), four-eyes `providers.production_on` request + apply forms, and single-operator confirmed close action (`ConfirmSubmit`).
  2. Locked payment channels list + lock/unlock forms with mandatory reasons.
  3. Versioned append-only payment fee-rate schedule (`Versi N`), single-channel update form (omitted channels automatically carry forward), and version history table.
- `apps/web/e2e/t106-console.spec.ts`: Playwright E2E at `mobile-320` and `desktop` covering `providers.read`-only read-only view, channel lock/unlock, append-only fee-rate publish, pre-sandbox refusal, sandbox pass recording, four-eyes approval via `SA-28` (`/admin/approvals`), production ON then OFF, zero secrets in rendered HTML, and zero horizontal overflow at 320 px.
- `docs/04-SYSTEM-ARCHITECTURE.md` (`SA-35`), `docs/17-UX-FLOWS-SCREEN-CONTRACTS.md`, and `docs/DEPLOY-COOLIFY.md` updated to reflect the live `SA-35` controls.
