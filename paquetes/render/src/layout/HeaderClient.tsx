"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ResolvedMedia } from "../media.tsx";
import { SiteLink } from "../SiteLink.tsx";
import { IconBag, IconClose, IconMenu, IconSearch } from "./icons.tsx";

export type HeaderNavItem = {
  id: string;
  label: string;
  href: string;
  active: boolean;
  children: { id: string; label: string; href: string }[];
};

export type HeaderClientProps = {
  brandName: string;
  homeHref: string;
  logoLight: ResolvedMedia | null;
  logoDark: ResolvedMedia | null;
  items: HeaderNavItem[];
  searchHref: string;
  cartHref: string;
  texts: { homeLabel: string; mainNav: string; mobileNav: string; openMenu: string; closeMenu: string; search: string; cart: string };
};

const ACTIVE = "underline decoration-1 underline-offset-[6px]";

/** Alto del logotipo del diseño base; el ancho sale de la proporción del archivo. */
const LOGO_HEIGHT = "h-[38px] w-auto md:h-[44px]";

function Logo({ logoLight, logoDark, brandName }: Pick<HeaderClientProps, "logoLight" | "logoDark" | "brandName">): ReactNode {
  // Sin archivo de logotipo, la marca se escribe como texto: ocupa el ancho de su contenido y hereda el color de la cabecera.
  if (logoLight === null) {
    return (
      <span data-brand="" className="block whitespace-nowrap text-[15px] font-semibold uppercase tracking-[0.2em]">
        {brandName}
      </span>
    );
  }
  return (
    <span data-brand="" className="block">
      {/* Sobre una imagen (cabecera transparente) se usa el logotipo claro, si existe. */}
      <Image
        src={logoLight.src}
        alt={brandName}
        width={logoLight.width}
        height={logoLight.height}
        priority
        unoptimized
        className={`${LOGO_HEIGHT} ${logoDark === null ? "" : "[body:has([data-heroe])_header:not([data-solida])_&]:hidden"}`}
      />
      {logoDark !== null && (
        <Image
          src={logoDark.src}
          alt=""
          width={logoDark.width}
          height={logoDark.height}
          priority
          unoptimized
          className={`hidden ${LOGO_HEIGHT} [body:has([data-heroe])_header:not([data-solida])_&]:block`}
        />
      )}
    </span>
  );
}

/*
 * La cabecera es transparente solo si la página tiene un héroe (elemento [data-heroe]) y no se ha
 * desplazado ni abierto el menú. Se resuelve con CSS (:has) para no leer la ruta al prerenderizar.
 */
export function HeaderClient({ brandName, homeHref, logoLight, logoDark, items, searchHref, cartHref, texts }: HeaderClientProps): ReactNode {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onScroll = (): void => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const close = (): void => setOpen(false);
  // Escape cierra el menú desde cualquier punto y devuelve el foco al botón que lo abrió (el elemento enfocado dentro del menú desaparece).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      setOpen(false);
      toggleRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);
  // Algunos navegadores no enfocan un botón al pulsarlo: el foco se deja en él de forma explícita, también al cerrar.
  const onToggle = (): void => {
    setOpen((v) => !v);
    toggleRef.current?.focus();
  };
  const solid = scrolled || open;

  return (
    <header
      data-solida={solid ? "" : undefined}
      className="fixed inset-x-0 top-0 z-50 bg-background text-ink shadow-[0_1px_0_var(--t-line)] transition-colors duration-300 [body:has([data-heroe])_&:not([data-solida])]:bg-transparent [body:has([data-heroe])_&:not([data-solida])]:text-background [body:has([data-heroe])_&:not([data-solida])]:shadow-none"
    >
      <div className="flex h-[76px] items-center justify-between px-5 md:px-8">
        <SiteLink href={homeHref} aria-label={texts.homeLabel} className="block shrink-0" onClick={close}>
          <Logo logoLight={logoLight} logoDark={logoDark} brandName={brandName} />
        </SiteLink>

        <nav aria-label={texts.mainNav} className="hidden lg:block">
          <ul className="flex items-center gap-9 text-[11px] font-normal uppercase tracking-[0.12em]">
            {items.map((item) => (
              <li key={item.id} className="group relative">
                <SiteLink href={item.href} className={`inline-block py-7 hover:underline hover:underline-offset-[6px] ${item.active ? ACTIVE : ""}`} aria-current={item.active ? "page" : undefined}>
                  {item.label}
                </SiteLink>
                {item.children.length > 0 && (
                  <ul className="invisible absolute left-1/2 top-full min-w-56 -translate-x-1/2 border border-line bg-background py-3 text-ink opacity-0 transition-opacity group-focus-within:visible group-focus-within:opacity-100 group-hover:visible group-hover:opacity-100">
                    {item.children.map((child) => (
                      <li key={child.id}>
                        <SiteLink href={child.href} className="block px-6 py-2 text-[11px] tracking-[0.1em] hover:bg-surface">
                          {child.label}
                        </SiteLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-5">
          <SiteLink href={searchHref} aria-label={texts.search} onClick={close}>
            <IconSearch className="h-6 w-6 transition-opacity hover:opacity-70" />
          </SiteLink>
          <SiteLink href={cartHref} aria-label={texts.cart} onClick={close}>
            <IconBag className="h-6 w-6 transition-opacity hover:opacity-70" />
          </SiteLink>
          <button ref={toggleRef} type="button" className="lg:hidden" aria-expanded={open} aria-controls="menu-movil" aria-label={open ? texts.closeMenu : texts.openMenu} onClick={onToggle}>
            {open ? <IconClose className="h-6 w-6" /> : <IconMenu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {open && (
        <nav id="menu-movil" aria-label={texts.mobileNav} className="max-h-[calc(100vh-76px)] overflow-y-auto border-t border-line bg-background px-5 pb-8 lg:hidden">
          <ul className="divide-y divide-line text-[12px] uppercase tracking-[0.12em] text-ink">
            {items.map((item) => (
              <li key={item.id} className="py-3">
                <SiteLink href={item.href} className="block py-1" aria-current={item.active ? "page" : undefined} onClick={close}>
                  {item.label}
                </SiteLink>
                {item.children.length > 0 && (
                  <ul className="mt-1 grid grid-cols-2 gap-x-4 pl-3 text-[11px] text-text">
                    {item.children.map((child) => (
                      <li key={child.id}>
                        <SiteLink href={child.href} className="block py-1.5" onClick={close}>
                          {child.label}
                        </SiteLink>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
