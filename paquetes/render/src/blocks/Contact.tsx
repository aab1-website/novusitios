import type { ReactElement } from "react";
import { IconMail, IconPhone } from "../layout/icons.tsx";
import { linkHref } from "../links.ts";
import { MediaImage } from "../media.tsx";
import { SiteLink } from "../SiteLink.tsx";
import { PLATFORM_TEXTS } from "../texts.ts";
import { Heading, itemLevel, proseHeadingBase } from "./heading.tsx";
import { BrandMark, hasCardContent, LocationCard, Rich, SECTION_TITLE_CLASS } from "./shared.tsx";
import type { BlockProps } from "./types.ts";

/** Título del formulario: la escala de títulos (26 px) en todos los anchos. */
const FORM_TITLE_CLASS = "text-titulo uppercase text-primary";

/** Formulario de contacto: solo se dibuja; el envío llega en el bloque 4. */
function ContactForm({ form, level }: { form: NonNullable<BlockProps<"contact">["block"]["form"]>; level: 1 | 2 | 3 }): ReactElement {
  // PLAN: DP3: el formulario no envía a ningún lado (sin `action`, sin manejador, botón deshabilitado); el envío, el asunto
  // (`form.subject`) y el campo trampa contra bots se conectan en el bloque 4.
  return (
    <div>
      {form.title !== undefined && (
        <Heading level={level} className={FORM_TITLE_CLASS}>
          {form.title}
        </Heading>
      )}
      {form.intro !== undefined && <p className="mb-8 mt-3 text-[14px]">{form.intro}</p>}
      <form className="space-y-7">
        <label className="block">
          <span className="etiqueta">{PLATFORM_TEXTS.formName}</span>
          <input name="name" required autoComplete="name" className="campo" />
        </label>
        <label className="block">
          <span className="etiqueta">{PLATFORM_TEXTS.formEmail}</span>
          <input name="email" type="email" required autoComplete="email" className="campo" />
        </label>
        <label className="block">
          <span className="etiqueta">{PLATFORM_TEXTS.formPhone}</span>
          <input name="phone" type="tel" autoComplete="tel" className="campo" />
        </label>
        <label className="block">
          <span className="etiqueta">{PLATFORM_TEXTS.formMessage}</span>
          <textarea name="message" required rows={5} className="campo resize-y" />
        </label>
        <button type="button" className="boton" disabled>
          {form.submitLabel}
        </button>
        <p className="text-[13px]">{PLATFORM_TEXTS.formDisabled}</p>
      </form>
    </div>
  );
}

/** Datos de contacto (ubicaciones, teléfonos, correos), texto, imagen y formulario opcional. */
export function Contact({ block, ctx, headingLevel }: BlockProps<"contact">): ReactElement {
  const { site } = ctx;
  // Una referencia a un `id` que ya no existe se omite sin error.
  const phones = block.phoneIds.flatMap((id) => site.contact.phones.filter((p) => p.id === id));
  const emails = block.emailIds.flatMap((id) => site.contact.emails.filter((e) => e.id === id));
  const locations = block.locationIds.flatMap((id) => site.locations.filter((l) => l.id === id));
  const showNames = locations.length > 1;
  const groups = locations
    .map((location) => ({ location, showName: showNames || location.name !== site.brand.name }))
    .filter(({ location, showName }) => hasCardContent(location, ctx, showName));
  const hasTitle = block.title !== undefined;
  const info = (
    <div>
      {block.showBrandLogo && <BrandMark ctx={ctx} />}
      {hasTitle && (
        <Heading level={headingLevel} className={`${SECTION_TITLE_CLASS} text-center leading-tight ${block.showBrandLogo ? "mt-6" : ""}`}>
          {block.title}
        </Heading>
      )}
      {block.body !== undefined && (
        <div className="mt-6 text-[14px]">
          <Rich text={block.body} ctx={ctx} headingBase={proseHeadingBase(headingLevel, hasTitle)} />
        </div>
      )}
      <ul className="mt-8 space-y-4 text-[14px] text-ink">
        {/* Cada ubicación es un grupo: lugar, teléfonos y horarios juntos. El nombre solo se omite si es la única y repite el de la marca. */}
        {groups.map(({ location, showName }, i) => (
          <li key={`${i}-${location.id}`}>
            <LocationCard location={location} ctx={ctx} showName={showName} />
          </li>
        ))}
        {phones.length > 0 && (
          <li className="flex gap-3">
            <IconPhone className="mt-1 h-4 w-4 shrink-0 text-primary" />
            <span>
              {phones.map((phone, i) => {
                const { href, external } = linkHref({ type: "phone", number: phone.number });
                return (
                  <span key={`${i}-${phone.id}`}>
                    {i > 0 && " · "}
                    <SiteLink href={href} external={external} className="hover:text-primary">
                      {phone.display}
                    </SiteLink>
                  </span>
                );
              })}
            </span>
          </li>
        )}
        {emails.map((email, i) => {
          const { href, external } = linkHref({ type: "email", address: email.address });
          return (
            <li key={`${i}-${email.id}`} className="flex gap-3">
              <IconMail className="mt-1 h-4 w-4 shrink-0 text-primary" />
              <SiteLink href={href} external={external} className="hover:text-primary">
                {email.label ?? email.address}
              </SiteLink>
            </li>
          );
        })}
      </ul>
      {block.image !== undefined && (
        <div className="mt-10">
          <MediaImage image={block.image} aspect="4:3" sizes="(min-width:768px) 50vw, 100vw" ctx={ctx} />
        </div>
      )}
    </div>
  );
  return (
    <div className={`contenedor seccion grid gap-14 ${block.form === undefined ? "" : "md:grid-cols-2"}`}>
      {info}
      {block.form !== undefined && <ContactForm form={block.form} level={itemLevel(headingLevel, hasTitle)} />}
    </div>
  );
}
