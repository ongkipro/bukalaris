import type { CollectedMethod, FunnelStepName, OrderSource, TrafficDevice } from "@bukalaris/db";

/** One name per fact, on the home page and here. */
export const FACT = { toShip: "Lama diproses", toArrive: "Lama di jalan", late: "Telat dikirim", codConfirmed: "COD dikonfirmasi", codRejected: "COD ditolak", returns: "Tingkat retur", lowStock: "Stok menipis", viewedNotSold: "Dilihat, belum laku", funnel: "Dari kunjungan ke pesanan" } as const;
export const SOURCE_LABEL: Record<OrderSource | "unknown", string> = { direct: "Langsung", search: "Pencarian", social: "Media sosial", whatsapp: "WhatsApp", meta_ads: "Iklan Meta", google_ads: "Iklan Google", tiktok_ads: "Iklan TikTok", affiliate: "Afiliasi", other: "Situs lain", chat: "Pesanan chat", unknown: "Tidak tercatat" };
export const DEVICE_LABEL: Record<TrafficDevice, string> = { phone: "HP", tablet: "Tablet", desktop: "Komputer" };
export const STEP_LABEL: Record<FunnelStepName, string> = { visit: "Kunjungan", product: "Lihat produk", cart: "Masuk keranjang", checkout: "Mulai checkout", order: "Pesanan" };
/** What each step counts, for "12 dari 40 yang mengisi keranjang". */
export const STEP_NOUN: Record<FunnelStepName, string> = { visit: "kunjungan", product: "yang melihat produk", cart: "yang mengisi keranjang", checkout: "yang mulai checkout", order: "pesanan" };
export const METHOD_LABEL: Record<CollectedMethod, string> = { cod: "COD", qris: "QRIS", va: "Virtual account", bank: "Transfer bank", other: "Lainnya" };
