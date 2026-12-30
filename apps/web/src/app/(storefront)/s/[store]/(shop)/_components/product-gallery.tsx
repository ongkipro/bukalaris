"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Thumbnails that change the large photo: a column beside it on a wide page, a row under it where a mouse cannot swipe. Each is a link to its photo
 * (`foto-1`, …) in the scroll-snap list `galleryId`, so it also works without a script; the script moves only that list and marks the photo in view.
 */
export function GalleryRail({ galleryId, thumbs }: { galleryId: string; thumbs: ReactNode[] }) {
  const rail = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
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
    <div className="relative hidden pointer-fine:block @3xl:block @5xl:col-start-1 @5xl:row-start-1">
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
                gallery.scrollTo({ left: i * gallery.clientWidth });
              }}
              className="block overflow-hidden rounded-md opacity-70 transition-opacity hover:opacity-100 aria-[current=true]:opacity-100 aria-[current=true]:ring-2 aria-[current=true]:ring-primary"
            >
              {thumb}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
