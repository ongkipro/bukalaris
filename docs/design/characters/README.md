# Bukalaris Public Site — Character Sheet & Art Direction

Locked character reference for the recurring cast on `bukalaris.com` (`apps/web/src/components/site/`). Every new scene or pose must match the existing cutouts (`home-owner.webp`, `home-courier.webp`, `home-buyer.webp`) and the pose sheets in this directory.

## Visual Style Rules

- **Rendering:** Clean soft-3D stylized editorial character illustration (smooth matte skin and fabric shading, gentle diffused studio lighting, grounded contact shadows).
- **Canvas & Palette:** Pale cool-white / soft canvas backdrop (`#f4f7fc` / `#eef3fa`) or clean zero-rim transparent cutout on `#005bbf` / `#ffffff`. Accent matches `--primary` (`#0068d6`) and `--shell` (`#005bbf`).
- **Hard Prohibitions:**
  - Zero text, letters, numbers, labels, price tags, or watermarks inside generated artwork.
  - Zero logos, real brand marks, or courier brand uniforms.
  - Zero batik patterns; use plain, modern everyday Indonesian casual clothing.
- **Delivery Format:** Static WebP (`<= 120 KB`), imported via static ES imports so `width` and `height` are explicit, paired with descriptive Indonesian `alt` text (or `alt=""` when decorative).

## Recurring Cast

### 1. Rani — Pemilik Toko (Shop Owner)
- **Canonical cutout:** `apps/web/src/components/site/home-owner.webp`
- **Pose sheet:** `docs/design/characters/rani-sheet.webp`
- **Identity:** Young Indonesian woman in her mid-20s, warm light-tan skin, dark brown expressive eyes, neat chin-length dark-brown bob haircut tucked slightly behind one ear.
- **Locked outfit:** Plain crisp white crew-neck t-shirt underneath an unbuttoned royal-blue (`#0068d6`) collared long-sleeve cotton shirt with rolled cuffs, dark navy trousers.
- **Expressions & Poses:**
  - *Welcoming / shop open:* bright smile, open-hand gesture presenting her store or shelves (`/` hero, `/cara-mulai`).
  - *Packing orders:* focused warm smile, placing folded casual knitwear into a plain brown kraft shipping box (`/fitur`).
  - *Checking finances / store operations:* calm smile at a plain silver laptop on a light oak desk (`/harga`, `/tentang`).
  - *Friendly contact:* warm wave while holding a plain dark smartphone (`/kontak`).

### 2. Dito — Kurir Pengiriman (Delivery Courier)
- **Canonical cutout:** `apps/web/src/components/site/home-courier.webp`
- **Pose sheet:** `docs/design/characters/dito-sheet.webp`
- **Identity:** Friendly young Indonesian man in his mid-20s, neat short side-parted black hair, warm light-tan skin, bright reassuring smile.
- **Locked outfit:** Plain white crew-neck t-shirt under a clean light-grey zip-up delivery jacket with royal-blue (`#0068d6`) shoulder panels, dark charcoal trousers, plain white sneakers.
- **Expressions & Poses:**
  - *Parcel pickup / carrying:* holding a plain sealed brown kraft cardboard box with both hands (`/` COD simulation & closing).
  - *COD handover:* politely handing over a plain kraft parcel to Sinta at her doorway (`/fitur/pengiriman-cod`).

### 3. Sinta — Pembeli (Online Buyer)
- **Canonical cutout:** `apps/web/src/components/site/home-buyer.webp`
- **Pose sheet:** `docs/design/characters/sinta-sheet.webp`
- **Identity:** Friendly young Indonesian woman in her mid-20s, dark hair tied in a neat low ponytail with soft face-framing strands, warm light-tan skin, gentle smile.
- **Locked outfit:** Soft cream crew-neck t-shirt under a cozy terracotta / peach-coral knit open cardigan, dark navy casual trousers.
- **Expressions & Poses:**
  - *Ordering on phone:* browsing and checking out happily on a plain dark smartphone (`/` money flow & closing).
  - *COD payment at doorstep:* smiling while paying cash from a plain brown wallet and receiving her kraft parcel from Dito (`/fitur/pengiriman-cod`).

## Companion Mascot (Console Empty States)

- The blue shopping-bag mascot with yellow-and-white awning (`apps/web/src/components/mascot/*.webp`) belongs primarily to Seller Admin / console empty states. On `bukalaris.com`, the human cast (Rani, Dito, Sinta) leads every narrative scene so sellers immediately see real commerce roles (owner, courier, buyer).
