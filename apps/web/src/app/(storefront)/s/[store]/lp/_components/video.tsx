"use client";

import { PlayIcon } from "lucide-react";
import { useState } from "react";

/**
 * The video block (T-212). Until the buyer taps, nothing is asked of YouTube: a cover from the store and a play button. Without JavaScript the
 * button is a link to the video. `youtube-nocookie.com` is the one address the security policy allows in a frame here.
 */
export function LandingVideo({ id, title, portrait, cover }: { id: string; title: string; portrait: boolean; cover?: { src: string; srcSet?: string | undefined; width: number; height: number } | undefined }) {
  const [playing, setPlaying] = useState(false);
  const name = title || "Video produk";
  return (
    <figure>
      <div className={`relative w-full overflow-hidden ${playing || cover ? "bg-black" : "lp-soft ring-1 ring-black/10 ring-inset"} ${portrait ? "mx-auto aspect-[9/16] max-w-[26rem]" : "aspect-video"}`} data-testid="lp-video">
        {playing ? (
          <iframe ref={(el) => el?.focus()} src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&playsinline=1&rel=0`} title={name} allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="absolute inset-0 size-full border-0" />
        ) : (
          <a href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer" onClick={(e) => { e.preventDefault(); setPlaying(true); }} aria-label={`Putar video: ${name}`} className="group absolute inset-0 grid place-items-center outline-none">
            {/* eslint-disable-next-line @next/next/no-img-element -- widths are rendered at upload (D-54); the optimizer is off */}
            {cover && <img src={cover.src} srcSet={cover.srcSet} sizes="(min-width: 44rem) 704px, 100vw" alt="" width={cover.width} height={cover.height} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />}
            <span aria-hidden className="relative grid size-16 place-items-center rounded-full bg-black/70 text-white ring-2 ring-white/80 group-focus-visible:bg-black group-focus-visible:ring-4 group-focus-visible:ring-white group-focus-visible:outline-4 group-focus-visible:outline-offset-4 group-focus-visible:outline-black"><PlayIcon className="size-7 translate-x-0.5 fill-current" /></span>
          </a>
        )}
      </div>
      {(title || !playing) && (
        <figcaption className="lp-wrap lp-muted">
          {title && <span className="lp-sm block">{title}</span>}
          {!playing && <span className="lp-xs block">Video diputar dari YouTube.</span>}
        </figcaption>
      )}
    </figure>
  );
}
