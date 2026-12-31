"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Thumbnails that change the large photo: a column beside it on a wide page, a row under it on tablet, and a compact
 * prev/next + dot pager on phones. Each thumbnail is a link to its photo (`foto-1`, …) in the scroll-snap list
 * `galleryId`, so it also works without a script; the script moves only that list and marks the photo in view.
 */
export function GalleryRail({ galleryId, thumbs }: { galleryId: string; thumbs: ReactNode[] }) {
  const rail = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  const scrollTo = (index: number) => {
    const gallery = document.getElementById(galleryId);
    if (!gallery) return;
    gallery.scrollTo({ left: index * gallery.clientWidth });
  };
  useEffect(() => {
    const gallery = document.getElementById(galleryId);
    if (!gallery) return;
    const slides = [...gallery.children];
    const observer = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && setAt(slides.indexOf(e.target))), { root: gallery, threshold: 0.6 });
    slides.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [galleryId]);
  useEffect(() => {
    const list = rail.current;
    const thumb = list?.children[at] as HTMLElement | undefined;
    if (list && thumb) list.scrollTo({ top: thumb.offsetTop - list.clientHeight / 2, left: thumb.offsetLeft - list.clientWidth / 2 });
  }, [at]);
  return (
    <div className="relative @5xl:col-start-1 @5xl:row-start-1">
      <div className="flex items-center justify-center gap-1 px-(--sf-gutter) pt-1.5 @3xl:hidden [@media(scripting:none)]:hidden">
        <button
          type="button"
          onClick={() => scrollTo(Math.max(0, at - 1))}
          disabled={at === 0}
          aria-label="Foto sebelumnya"
          className="inline-flex size-11 items-center justify-center rounded-full text-foreground outline-none hover:bg-muted disabled:opacity-30"
        >
          <ChevronLeftIcon className="size-4" aria-hidden />
        </button>
        <div className="flex items-center">
          {thumbs.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => scrollTo(i)}
              aria-label={`Foto ${i + 1} dari ${thumbs.length}`}
              aria-current={i === at ? "true" : undefined}
              className="inline-flex h-11 min-w-7 items-center justify-center rounded-full px-1 outline-none"
            >
              <span aria-hidden className={i === at ? "h-2 w-5 rounded-full bg-primary transition-all" : "size-2 rounded-full bg-foreground/25 transition-all"} />
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => scrollTo(Math.min(thumbs.length - 1, at + 1))}
          disabled={at === thumbs.length - 1}
          aria-label="Foto berikutnya"
          className="inline-flex size-11 items-center justify-center rounded-full text-foreground outline-none hover:bg-muted disabled:opacity-30"
        >
          <ChevronRightIcon className="size-4" aria-hidden />
        </button>
      </div>
      <div className="hidden @3xl:block">
        <ul ref={rail} aria-label="Pilih foto" className="relative flex gap-2 overflow-auto px-(--sf-gutter) py-2 [scrollbar-width:none] @3xl:-mx-1 @3xl:px-1 @3xl:pt-3 @3xl:pb-1 @5xl:absolute @5xl:inset-[-0.25rem] @5xl:mx-0 @5xl:flex-col @5xl:p-1">
          {thumbs.map((thumb, i) => (
            <li key={i} className="w-16 shrink-0">
              <a
                href={`#foto-${i + 1}`}
                aria-label={`Foto ${i + 1} dari ${thumbs.length}`}
                aria-current={i === at ? "true" : undefined}
                onClick={(e) => {
                  const gallery = document.getElementById(galleryId);
                  if (!gallery) return;
                  e.preventDefault();
                  scrollTo(i);
                }}
                className="block overflow-hidden rounded-md opacity-70 transition-opacity hover:opacity-100 aria-[current=true]:opacity-100 aria-[current=true]:ring-2 aria-[current=true]:ring-primary"
              >
                {thumb}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
