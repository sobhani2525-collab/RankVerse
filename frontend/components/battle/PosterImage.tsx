"use client";

import Image from "next/image";
import { useState } from "react";

export default function PosterImage({ src, sizes, alt = "", zoom = false }: {
  src: string | null;
  sizes: string;
  alt?: string;
  zoom?: boolean;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!src || failed === src) {
    return (
      <span className="absolute inset-0 grid place-items-center bg-[radial-gradient(ellipse_at_top,#534476,#191e38_75%)]" role={alt ? "img" : undefined} aria-label={alt || undefined}>
        <svg aria-hidden="true" viewBox="0 0 64 64" className="w-1/3 -rotate-12 text-violet-light/75" fill="none" stroke="currentColor" strokeWidth="2.5">
          <rect x="7" y="12" width="50" height="40" rx="6" />
          <path d="M7 21h50M7 43h50M17 12v9m10-9v9m10-9v9m10-9v9M17 43v9m10-9v9m10-9v9m10-9v9" />
          <path d="M28 26v12l10-6z" fill="currentColor" />
        </svg>
      </span>
    );
  }
  return (
    <Image src={src} alt={alt} fill sizes={sizes} onError={() => setFailed(src)}
      className={`object-cover ${zoom ? "motion-safe:transition-transform duration-500 motion-safe:group-hover:scale-105" : ""}`} />
  );
}
