"use client";

import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useRef } from "react";

/**
 * The admin menu: one row that slides sideways on a phone, with the current
 * page marked. It marks whichever links it is given, so the layout alone
 * decides which pages a person sees.
 */
export function AdminNav({ children }: { children: ReactNode }) {
  const nav = useRef<HTMLElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    for (const link of nav.current?.querySelectorAll("a") ?? []) {
      const here = pathname === link.pathname || pathname.startsWith(`${link.pathname}/`);
      if (here) {
        link.setAttribute("aria-current", "page");
        nav.current?.scrollTo({ left: link.offsetLeft - (nav.current.clientWidth - link.offsetWidth) / 2 });
      } else {
        link.removeAttribute("aria-current");
      }
    }
  }, [pathname]);

  return (
    <nav
      ref={nav}
      className="no-scrollbar relative max-sm:[mask-image:linear-gradient(to_right,black_85%,transparent)] max-sm:pr-12 -mx-5 flex items-center gap-1 overflow-x-auto px-5 text-sm whitespace-nowrap text-neutral-600 [&_a]:flex [&_a]:min-h-11 [&_a]:items-center [&_a]:rounded-full [&_a]:px-3 [&_a[aria-current]]:bg-brand-soft [&_a[aria-current]]:font-semibold [&_a[aria-current]]:text-brand [&_button]:min-h-11 [&_button]:px-3 [&>span]:ml-auto [&>span]:pl-3"
    >
      {children}
    </nav>
  );
}
