import Image from "next/image";
import type { Site } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { linkHref } from "../links.ts";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { LocationPhones } from "../blocks/shared.tsx";
import { IconClock, IconPin } from "./icons.tsx";

type Location = Site["locations"][number];

/** Una ubicación va a la columna de horarios si tiene horarios o aviso; si no, su nombre acompaña a la dirección. */
function hasSchedule(location: Location): boolean {
  return location.hours.length > 0 || location.note !== undefined;
}

/** Números de teléfono que el pie ya enlaza de forma general: no se repiten dentro de una ubicación. */
function footerPhoneNumbers(site: Site): ReadonlySet<string> {
  const numbers = new Set<string>();
  for (const item of site.footer.links) if (item.link.type === "phone") numbers.add(item.link.number);
  return numbers;
}

/**
 * Pie del sitio: logotipo o nombre, enlaces, una columna de direcciones y una de horarios (si el sitio muestra las
 * ubicaciones) y derechos.
 */
export function Footer({ ctx }: { ctx: RenderContext }): ReactNode {
  const { site, media } = ctx;
  const { brand, footer } = site;
  // El pie es oscuro: se prefiere el logotipo para fondo oscuro; sin archivo, la marca se escribe como texto.
  const logo = (brand.logoOnDark === undefined ? null : media.resolve(brand.logoOnDark)) ?? media.resolve(brand.logoOnLight);
  const locations = footer.showLocations ? site.locations : [];
  const addressed = locations.filter((l) => l.address !== undefined || l.city !== undefined);
  const scheduled = locations.filter(hasSchedule);
  const alreadyLinked = footerPhoneNumbers(site);
  return (
    <footer className="bg-primary text-[13px] text-background/80">
      <div className="contenedor grid gap-10 py-14 text-center md:grid-cols-4 md:items-start">
        <div className="flex justify-center md:justify-start">
          {logo === null ? (
            // Sin archivo se reserva el alto de un logotipo típico para que el pie no cambie al subirlo.
            <span data-brand="" className="flex h-[50px] w-[170px] items-center justify-center md:justify-start">
              <span className="text-[15px] font-semibold uppercase tracking-[0.2em] text-background">{brand.name}</span>
            </span>
          ) : (
            <Image data-brand="" src={logo.src} alt={brand.name} width={logo.width} height={logo.height} unoptimized className="h-auto w-[170px]" />
          )}
        </div>
        <nav aria-label={PLATFORM_TEXTS.footerNav}>
          <ul className="space-y-2 text-[11px] uppercase tracking-[0.12em]">
            {footer.links.map((item) => {
              const { href, external } = linkHref(item.link);
              return (
                <li key={item.id}>
                  <SiteLink href={href} external={external} className="hover:text-background">
                    {item.label}
                  </SiteLink>
                </li>
              );
            })}
          </ul>
        </nav>
        {addressed.length > 0 && (
          <div className="flex flex-col items-center gap-2">
            <IconPin className="h-4 w-4" />
            {addressed.map((location, i) => (
              <p key={`${i}-${location.id}`} className={i > 0 ? "mt-2" : undefined}>
                {!hasSchedule(location) && (
                  <>
                    <span className="text-background">{location.name}</span>
                    <br />
                  </>
                )}
                {location.address}
                {location.address !== undefined && location.city !== undefined && <br />}
                {location.city}
                <LocationPhones location={location} ctx={ctx} linkClassName="hover:text-background" omitNumbers={alreadyLinked} />
              </p>
            ))}
          </div>
        )}
        {scheduled.length > 0 && (
          <div className="flex flex-col items-center gap-2">
            <IconClock className="h-4 w-4" />
            {scheduled.map((location, i) => (
              <p key={`${i}-${location.id}`} className={i > 0 ? "mt-2" : undefined}>
                <span className="text-background">{location.name}</span>
                {location.hours.length > 0 && (
                  <>
                    <br />
                    {PLATFORM_TEXTS.hoursLabel}
                  </>
                )}
                {location.hours.map((line, j) => (
                  <span key={`${j}-${line}`}>
                    <br />
                    {line}
                  </span>
                ))}
                {location.note !== undefined && (
                  <>
                    <br />
                    {location.note}
                  </>
                )}
                {location.address === undefined && location.city === undefined && (
                  <LocationPhones location={location} ctx={ctx} linkClassName="hover:text-background" omitNumbers={alreadyLinked} />
                )}
              </p>
            ))}
          </div>
        )}
      </div>
      <div className="border-t border-background/10 py-4 text-center text-[11px] text-background/50">© {footer.copyright}</div>
    </footer>
  );
}
