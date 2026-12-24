"use client";

import { createContext, createElement, useContext, type ReactNode } from "react";

const CsrfContext = createContext<string | null>(null);

/** Request-rendered transport only. Original server actions must verify the token. */
export function CsrfProvider({ token, children }: { token: string | null; children: ReactNode }) {
  return createElement(CsrfContext.Provider, { value: token }, children);
}

/** For an action called from a menu or dialog, where there is no form to carry `CsrfField`: put it in the FormData as `_csrf`. */
export const useCsrfToken = () => useContext(CsrfContext);

export function CsrfField({ token }: { token?: string | null } = {}) {
  const current = useContext(CsrfContext);
  const value = token ?? current;
  return value ? createElement("input", { type: "hidden", name: "_csrf", value }) : null;
}
