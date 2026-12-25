import { hostRootsFromEnv, normalizeHostname, type HostRoots } from "./host.ts";
import { DomainError } from "./scoped.ts";

// T-15 (DOM-2): which host a seller may claim. Pure: no database, no DNS. Everything refused here is refused before a row or a provider call exists.

/** A longer name does not fit the common name of a certificate (Cloudflare for SaaS, error 1469). */
export const CUSTOM_HOST_MAX = 64;
const HOST = /^(?=.{4,64}$)(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Names that never exist on the public internet (RFC 6761, RFC 6762, RFC 2606, ICANN `internal`). */
const LOCAL_TLD = /\.(?:localhost|local|internal|test|example|invalid|arpa|onion|lan|home)$/;
/** Endings under which people register: any `co.<country>` and its like, and those of `.id` alone. */
const SECOND_LEVEL = /\.(?:(?:co|com|net|org|gov|edu|ac|or|go)\.[a-z]{2}|(?:web|my|biz|sch|desa|ponpes|mil)\.id)$/;

/**
 * Is this the registered name itself? A CNAME cannot stand there, so only names below it are accepted (D-31).
 * lazy: a short rule instead of the Public Suffix List; an ending it does not know passes and then fails at the seller's own DNS. Use the list if apex domains come.
 */
export const isApexHost = (host: string): boolean => host.split(".").length <= (SECOND_LEVEL.test(`.${host}`) ? 3 : 2);

/** `www` of `www.toko.com`, `shop.jakarta` of `shop.jakarta.toko.co.id`. */
export function recordName(host: string): string {
  const labels = host.split(".");
  const at = labels.findIndex((_, i) => isApexHost(labels.slice(i).join(".")));
  return labels.slice(0, at).join(".") || host;
}

/** Could this Host header be a seller's domain at all? Asked before any lookup: no address, no single label, nothing under a root of ours. */
export function customHostCandidate(host: string | null | undefined, roots: HostRoots = hostRootsFromEnv()): string | null {
  const name = normalizeHostname(host);
  if (!HOST.test(name)) return null;
  return [roots.platform, roots.store].some((root) => name === root || name.endsWith(`.${root}`)) ? null : name;
}

const refuse = (code: string, message: string): never => {
  throw new DomainError(code, message);
};

/** The host a seller typed, or the reason it cannot be connected. A pasted address may carry `https://` and a last slash; a port, a path or a user may not. */
export function parseCustomHost(input: unknown, roots: HostRoots = hostRootsFromEnv()): string {
  const typed = (typeof input === "string" ? input : "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "").replace(/\.$/, "");
  // Letters outside ASCII, typed or already encoded, are how one name is made to look like another. The seller's own ASCII name is always available.
  if (/[^\x00-\x7f]/.test(typed) || /(?:^|\.)xn--/.test(typed)) refuse("domain_letters", "Pakai domain dengan huruf a sampai z, angka, dan tanda hubung saja.");
  if (typed.length > CUSTOM_HOST_MAX) refuse("domain_long", `Domain paling panjang ${CUSTOM_HOST_MAX} karakter.`);
  const shape = "Tulis domain saja, misalnya www.tokomu.com.";
  if (!HOST.test(typed)) refuse("domain_invalid", shape);
  if ([roots.platform, roots.store].some((root) => typed === root || typed.endsWith(`.${root}`)) || typed.replaceAll("-", "").includes("bukalaris"))
    refuse("domain_reserved", "Domain ini milik atau mirip alamat Bukalaris. Pakai domain tokomu sendiri.");
  if (LOCAL_TLD.test(typed)) refuse("domain_invalid", shape);
  if (isApexHost(typed)) refuse("domain_apex", `Domain utama tidak bisa memakai record CNAME. Pakai www.${typed}.`);
  return typed;
}
