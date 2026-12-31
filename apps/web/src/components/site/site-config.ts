import { surfaceOriginsFromEnv } from "@bukalaris/db/host";
import type { Metadata } from "next";
import shareCard from "@/components/brand/share-card.png";

export const SITE = {
  name: "Bukalaris",
  domain: "bukalaris.com",
  tagline: "Buka toko langsung laris",
  slogan: "Buka Toko Langsung Laris",
  brandLine: "bukalaris.com | Buka toko langsung laris",
  storeDomainPattern: "namatoko.bukalaris.id",
  company: {
    brand: "TEMAN",
    url: "https://teman.asia",
    legalName: "CV Teknologi Memakmurkan Negeri",
    location: "Kota Malang, Jawa Timur, Indonesia",
  },
  contact: {
    email: "agent@teman.asia",
    emailHref: "mailto:agent@teman.asia?subject=Permintaan%20undangan%20Bukalaris",
    whatsappDisplay: "0821-3609-3430",
    whatsappHref:
      "https://wa.me/6282136093430?text=Halo%20tim%20Bukalaris%2C%20saya%20ingin%20meminta%20undangan%20buka%20toko.",
  },
} as const;

export const PRIMARY_NAV = [
  { href: "/fitur", label: "Fitur" },
  { href: "/harga", label: "Harga" },
  { href: "/cara-mulai", label: "Cara Mulai" },
  { href: "/tentang", label: "Tentang" },
  { href: "/kontak", label: "Kontak" },
] as const;

export const LEGAL_NAV = [
  { href: "/syarat-ketentuan", label: "Syarat & Ketentuan" },
  { href: "/kebijakan-privasi", label: "Kebijakan Privasi" },
  { href: "/syarat-afiliasi", label: "Syarat Afiliasi" },
] as const;

export function sellerLoginUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${surfaceOriginsFromEnv(env).appOrigin}/login`;
}

export function affiliateLoginUrl(env: NodeJS.ProcessEnv = process.env): string {
  return `${surfaceOriginsFromEnv(env).affiliateOrigin}/affiliate/login`;
}

export function publicOrigin(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.PLATFORM_ORIGIN?.trim().replace(/\/+$/, "");
  return configured && /^https?:\/\//.test(configured) ? configured : "https://bukalaris.com";
}

export function siteMetadata({
  path,
  title,
  description,
}: {
  path: string;
  title: string;
  description: string;
}): Metadata {
  const origin = publicOrigin();
  const normalizedPath = path === "/" ? "" : path;
  const canonical = `${origin}${normalizedPath || "/"}`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: SITE.name,
      locale: "id_ID",
      type: "website",
      images: [{ url: `${origin}${shareCard.src}`, width: shareCard.width, height: shareCard.height, alt: `${SITE.name}. ${SITE.slogan}` }],
    },
  };
}
