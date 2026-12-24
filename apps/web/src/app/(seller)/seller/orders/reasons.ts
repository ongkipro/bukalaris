/** Ready reasons for stopping an order; the reason itself stays free text. */
export const REJECT_REASONS = ["Tidak bisa dihubungi", "Pembeli batal pesan", "Alamat tidak jelas", "Pesanan ganda"] as const;
export const CANCEL_REASONS = ["Pembeli minta batal", "Stok habis", "Tidak terjangkau kurir", "Pesanan ganda"] as const;
