import Image from "next/image";
import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { linkHref } from "../links.ts";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { LocationPhones } from "../blocks/shared.tsx";
import { IconPin } from "./icons.tsx";

/** Pie del sitio: logotipo o nombre, enlaces, ubicaciones (si el sitio las muestra) y derechos. */
export function Footer({ ctx }: { ctx: RenderContext }): ReactNode {
  const { site, media } = ctx;
  const { brand, footer } = site;
  // El pie es oscuro: se prefiere el logotipo para fondo oscuro; sin archivo, la marca se escribe como texto.
  const logo = (brand.logoOnDark === undefined ? null : media.resolve(brand.logoOnDark)) ?? media.resolve(brand.logoOnLight);
  const locations = footer.showLocations ? site.locations : [];
  return (
    <footer className="bg-primary text-[13px] text-background">
      <div className="contenedor grid gap-10 py-14 text-center md:grid-cols-4 md:items-start">
        <div className="flex justify-center md:justify-start">
          {logo === null ? (
            <span data-brand="" className="text-[15px] font-semibold uppercase tracking-[0.2em]">{brand.name}</span>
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
                  <SiteLink href={href} external={external} className="hover:underline">
                    {item.label}
                  </SiteLink>
                </li>
              );
            })}
          </ul>
        </nav>
        {locations.map((location) => (
          <div key={location.id} className="flex flex-col items-center gap-2">
            <IconPin className="h-6 w-6" />
            <p>
              <span className="font-semibold">{location.name}</span>
              {location.address !== undefined && (
                <>
                  <br />
                  {location.address}
                </>
              )}
              {location.city !== undefined && (
                <>
                  <br />
                  {location.city}
                </>
              )}
              {location.hours.map((line, i) => (
                <span key={`${i}-${line}`}>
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
              <LocationPhones location={location} ctx={ctx} linkClassName="hover:underline" />
            </p>
          </div>
        ))}
      </div>
      <div className="border-t border-background py-4 text-center text-[11px]">© {footer.copyright}</div>
    </footer>
  );
}
