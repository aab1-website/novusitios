import Image from "next/image";
import type { Action, Image as ImageRef, Site } from "@novusitios/esquema";
import type { ReactNode } from "react";
import type { RenderContext } from "../context.ts";
import { linkHref } from "../links.ts";
import { MediaImage } from "../media.tsx";
import { RichText, type RichTextHeadingBase } from "../richtext/RichText.tsx";
import { SiteLink } from "../SiteLink.tsx";
import { IconClock, IconPin } from "../layout/icons.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";

/** Clase del título de sección (la misma de `.titulo-seccion`, sin forzar el centrado). */
export const SECTION_TITLE_CLASS = "text-titulo uppercase tracking-wide text-primary md:text-titulo-grande";

/** Título editorial (junto a una imagen o sobre un texto a la izquierda): la misma escala que el centrado, sin espaciado entre letras. */
export const EDITORIAL_TITLE_CLASS = "text-titulo uppercase text-primary md:text-titulo-grande";

/** Alineación del texto, con clases literales para que Tailwind las genere. */
export const TEXT_ALIGN_CLASSES = Object.freeze({ left: "text-left", center: "text-center", right: "text-right" });

/** Texto con formato: siempre por `RichText`, con los enlaces del sitio. */
export function Rich({ text, ctx, className, headingBase, tight }: { text: string; ctx: RenderContext; className?: string; headingBase: RichTextHeadingBase; tight?: boolean }): ReactNode {
  const content = <RichText text={text} legal={ctx.site.legal} linkComponent={SiteLink} headingBase={headingBase} tight={tight} />;
  return className === undefined ? content : <div className={className}>{content}</div>;
}

/** Acción de un bloque: el destino sale siempre de `linkHref`. */
export function ActionLink({ action, className }: { action: Action; className: string }): ReactNode {
  const { href, external } = linkHref(action.link);
  return (
    <SiteLink href={href} external={external} className={className}>
      {action.label}
    </SiteLink>
  );
}

/**
 * Imagen que llena su contenedor (héroe, franja, diapositiva). Un marcador sin archivo se pinta con el color primario,
 * porque el texto que se dibuja encima es del color de fondo.
 */
export function FillImage({ image, sizes, priority, ctx }: { image: ImageRef; sizes: string; priority?: boolean; ctx: RenderContext }): ReactNode {
  return (
    <div className="absolute inset-0 [&>*]:h-full [&_[data-media-placeholder]]:bg-primary">
      <MediaImage image={image} aspect="16:9" sizes={sizes} priority={priority} ctx={ctx} />
    </div>
  );
}

/** Alto del logotipo del comercio en el diseño base, con clases literales para que Tailwind las genere. El ancho sale de la proporción del archivo. */
export const BRAND_HEIGHT_CLASSES = Object.freeze({ standard: "h-[59px]", wide: "h-[65px]" });

/**
 * Logotipo del comercio, o su nombre escrito si aún no hay archivo. El nombre escrito ocupa el ancho de su contenido;
 * la imagen, el alto fijo del diseño con el ancho que le corresponde por su proporción.
 */
export function BrandMark({ ctx, className, width = "standard" }: { ctx: RenderContext; className?: string; width?: keyof typeof BRAND_HEIGHT_CLASSES }): ReactNode {
  const { brand } = ctx.site;
  const logo = ctx.media.resolve(brand.logoOnLight);
  if (logo === null) {
    return (
      <span data-brand="" className={`block w-fit text-[15px] font-semibold uppercase tracking-[0.2em] text-primary ${className ?? ""}`}>
        {brand.name}
      </span>
    );
  }
  return <Image data-brand="" src={logo.src} alt={brand.name} width={logo.width} height={logo.height} unoptimized className={`w-auto max-w-full ${BRAND_HEIGHT_CLASSES[width]} ${className ?? ""}`} />;
}

type Location = Site["locations"][number];

/**
 * Teléfonos de una ubicación, como enlaces `tel:` separados por un punto medio; un identificador que ya no existe se omite.
 * Va dentro de un párrafo, tras un salto de línea. No dibuja nada si la ubicación no tiene teléfonos vigentes.
 */
export function LocationPhones({
  location,
  ctx,
  linkClassName,
  breakBefore = true,
}: {
  location: Location;
  ctx: RenderContext;
  linkClassName: string;
  /** Salto de línea previo; se omite si los teléfonos son lo primero del párrafo. */
  breakBefore?: boolean;
}): ReactNode {
  const phones = location.phoneIds.flatMap((id) => ctx.site.contact.phones.filter((p) => p.id === id));
  if (phones.length === 0) return null;
  return (
    <>
      {breakBefore && <br />}
      {phones.map((phone, i) => {
        const { href, external } = linkHref({ type: "phone", number: phone.number });
        return (
          <span key={`${phone.id}-${i}`}>
            {i > 0 && " · "}
            <SiteLink href={href} external={external} className={linkClassName}>
              {phone.display}
            </SiteLink>
          </span>
        );
      })}
    </>
  );
}

/** Si la ubicación tiene al menos un teléfono vigente (un identificador que ya no existe no cuenta). */
function hasPhones(location: Location, ctx: RenderContext): boolean {
  return location.phoneIds.some((id) => ctx.site.contact.phones.some((p) => p.id === id));
}

/** Si `LocationPlace` dibuja algo: nombre, dirección, aviso o teléfonos. */
export function hasPlace(location: Location, ctx: RenderContext, showName: boolean): boolean {
  return showName || location.address !== undefined || location.city !== undefined || location.note !== undefined || hasPhones(location, ctx);
}

/** Si la ubicación dibuja algo en `LocationCard`: lugar u horarios. */
export function hasCardContent(location: Location, ctx: RenderContext, showName: boolean): boolean {
  return hasPlace(location, ctx, showName) || location.hours.length > 0;
}

/**
 * Línea de lugar de una ubicación: nombre, dirección y ciudad, con el aviso y los teléfonos. Solo no dibuja nada si no
 * hay ninguno de ellos: una ubicación con solo teléfonos conserva sus teléfonos.
 */
export function LocationPlace({ location, ctx, showName }: { location: Location; ctx: RenderContext; showName: boolean }): ReactNode {
  if (!hasPlace(location, ctx, showName)) return null;
  const address = [location.address, location.city].filter((part): part is string => part !== undefined).join(", ");
  return (
    <div className="flex gap-3">
      <IconPin className="mt-1 h-4 w-4 shrink-0 text-primary" />
      <p>
        {showName && <span className="block font-semibold">{location.name}</span>}
        {address}
        {/* PLAN: el aviso (`note`) se muestra siempre que exista, como en el pie; el plan solo exige mostrarlo cuando no hay dirección. */}
        {location.note !== undefined && (
          <>
            {address !== "" && <br />}
            {location.note}
          </>
        )}
        <LocationPhones location={location} ctx={ctx} linkClassName="hover:text-primary" breakBefore={address !== "" || location.note !== undefined} />
      </p>
    </div>
  );
}

/** Línea de horarios de una ubicación, con su rótulo; sin horarios no dibuja nada. */
export function LocationHours({ location }: { location: Location }): ReactNode {
  if (location.hours.length === 0) return null;
  return (
    <div className="flex gap-3">
      <IconClock className="mt-1 h-4 w-4 shrink-0 text-primary" />
      <p>
        {PLATFORM_TEXTS.hoursLabel} {location.hours.join(" · ")}
      </p>
    </div>
  );
}

/**
 * Ubicación en dos líneas: lugar (con sus teléfonos) y horarios, siempre juntos. El nombre se muestra salvo que quien
 * llama lo omita (`showName`).
 */
export function LocationCard({ location, ctx, showName = true }: { location: Location; ctx: RenderContext; showName?: boolean }): ReactNode {
  if (!hasCardContent(location, ctx, showName)) return null;
  return (
    <div className="space-y-4 text-[14px] text-ink">
      <LocationPlace location={location} ctx={ctx} showName={showName} />
      <LocationHours location={location} />
    </div>
  );
}
