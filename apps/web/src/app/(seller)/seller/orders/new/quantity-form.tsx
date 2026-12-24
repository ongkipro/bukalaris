"use client";

import { differs } from "@/components/form-guard";
import Form from "next/form";
import type { ComponentProps } from "react";

/** The quantities of a chat order: a changed one counts as soon as its field is left. Without JavaScript the form has its own button. */
export function QuantityForm(props: ComponentProps<typeof Form>) {
  return <Form {...props} onBlur={(e) => { const form = e.currentTarget; if (differs(form) && form.checkValidity()) form.requestSubmit(); }} />;
}
