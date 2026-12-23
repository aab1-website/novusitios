"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { PLATFORM_TEXTS } from "../texts.ts";

type Status = "idle" | "sending" | "sent" | "error" | "tooMany";

const MESSAGES: Readonly<Record<Status, string>> = {
  idle: "",
  sending: PLATFORM_TEXTS.formSending,
  sent: PLATFORM_TEXTS.formSent,
  error: PLATFORM_TEXTS.formError,
  tooMany: PLATFORM_TEXTS.formTooMany,
};

const ACTION = "/api/contacto/";

/**
 * Formulario de contacto. Envía JSON con `fetch`; sin JavaScript, el navegador lo envía por POST y el servidor devuelve a
 * la misma página con `#enviado-<bloque>` o `#error-<bloque>`, cuyo aviso muestra CSS (`:target`). Si el comercio no lo tiene habilitado, se dibuja deshabilitado y con su aviso.
 */
export function ContactFormClient({ blockId, enabled, submitLabel }: { blockId: string; enabled: boolean; submitLabel: string }): ReactElement {
  const [status, setStatus] = useState<Status>("idle");

  async function send(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!enabled || status === "sending") return;
    const form = event.currentTarget;
    setStatus("sending");
    try {
      const response = await fetch(ACTION, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      if (response.ok) form.reset();
      setStatus(response.ok ? "sent" : response.status === 429 ? "tooMany" : "error");
    } catch {
      setStatus("error");
    }
  }

  return (
    <form method="post" action={enabled ? ACTION : undefined} onSubmit={send} className="space-y-7">
      {enabled && (
        <>
          <input type="hidden" name="blockId" value={blockId} />
          {/* Campo trampa contra envíos automáticos: fuera de la vista, del teclado y de los lectores de pantalla. */}
          <div aria-hidden="true" className="absolute -left-[10000px]">
            <input type="text" name="website" tabIndex={-1} autoComplete="off" />
          </div>
        </>
      )}
      <label className="block">
        <span className="etiqueta">{PLATFORM_TEXTS.formName}</span>
        <input name="name" required minLength={3} maxLength={120} autoComplete="name" className="campo" />
      </label>
      <label className="block">
        <span className="etiqueta">{PLATFORM_TEXTS.formEmail}</span>
        <input name="email" type="email" required maxLength={160} autoComplete="email" className="campo" />
      </label>
      <label className="block">
        <span className="etiqueta">{PLATFORM_TEXTS.formPhone}</span>
        <input name="phone" type="tel" maxLength={20} pattern="(?=(?:[^0-9]*[0-9]){6})[0-9 \+\(\)\-]{6,20}" autoComplete="tel" className="campo" />
      </label>
      <label className="block">
        <span className="etiqueta">{PLATFORM_TEXTS.formMessage}</span>
        <textarea name="message" required minLength={10} maxLength={2000} rows={5} className="campo resize-y" />
      </label>
      <button type={enabled ? "submit" : "button"} className="boton" disabled={!enabled || status === "sending"}>
        {submitLabel}
      </button>
      {enabled ? (
        <>
          <p role="status" className="text-[13px]">
            {MESSAGES[status]}
          </p>
          {/* Avisos del envío sin JavaScript: ocultos salvo que la dirección termine en su fragmento. */}
          <p id={`enviado-${blockId}`} role="status" tabIndex={-1} className="hidden scroll-mt-40 text-[13px] target:block">
            {PLATFORM_TEXTS.formSent}
          </p>
          <p id={`error-${blockId}`} role="alert" tabIndex={-1} className="hidden scroll-mt-40 text-[13px] target:block">
            {PLATFORM_TEXTS.formRedirectError}
          </p>
        </>
      ) : (
        <p className="text-[13px]">{PLATFORM_TEXTS.formDisabled}</p>
      )}
    </form>
  );
}
