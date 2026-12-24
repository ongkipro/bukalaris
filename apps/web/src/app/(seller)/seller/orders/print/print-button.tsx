"use client";

import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog; whether paper came out is not known, so nothing is recorded. */
export const PrintButton = () => <Button type="button" onClick={() => window.print()}>Cetak</Button>;
