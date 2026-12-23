// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLATFORM_TEXTS } from "../texts.ts";
import { ContactFormClient } from "./ContactFormClient.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const fetchMock = vi.fn();

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

const mount = (enabled: boolean) => act(() => root.render(<ContactFormClient blockId="bloque-1" enabled={enabled} submitLabel="Enviar" />));
const field = (name: string) => host.querySelector(`[name="${name}"]`) as HTMLInputElement;
const submit = () => act(async () => void host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const status = () => host.querySelector('[role="status"]')?.textContent;

function fill(): void {
  field("name").value = "Persona Ficticia";
  field("email").value = "persona@correo.example";
  field("message").value = "Mensaje ficticio de prueba.";
}

describe("ContactFormClient", () => {
  it("envía JSON con el bloque, sin asunto, y avisa del envío", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 201 });
    mount(true);
    expect(status()).toBe("");
    fill();
    await submit();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/contacto/");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ blockId: "bloque-1", website: "", name: "Persona Ficticia", email: "persona@correo.example", phone: "", message: "Mensaje ficticio de prueba." });
    expect(status()).toBe(PLATFORM_TEXTS.formSent);
    expect(field("name").value).toBe("");
  });

  it.each([
    [429, PLATFORM_TEXTS.formTooMany],
    [422, PLATFORM_TEXTS.formError],
  ])("con %i conserva lo escrito y avisa", async (code, text) => {
    fetchMock.mockResolvedValue({ ok: false, status: code });
    mount(true);
    fill();
    await submit();
    expect(status()).toBe(text);
    expect(field("name").value).toBe("Persona Ficticia");
  });

  it("mientras envía, el botón está deshabilitado y no envía dos veces", async () => {
    let fail!: (reason: Error) => void;
    fetchMock.mockReturnValue(new Promise((_resolve, reject) => (fail = reject)));
    mount(true);
    fill();
    await submit();
    expect(status()).toBe(PLATFORM_TEXTS.formSending);
    expect(host.querySelector("button")!.disabled).toBe(true);
    await submit();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => fail(new Error("sin red")));
    expect(status()).toBe(PLATFORM_TEXTS.formError);
  });

  it("el patrón del teléfono coincide con el del servidor", () => {
    mount(true);
    // El navegador compila `pattern` con la marca `v` y lo ancla a los extremos.
    const pattern = new RegExp(`^(?:${field("phone").getAttribute("pattern")})$`, "v");
    for (const phone of ["+591 70000000", "(2) 244-0000"]) expect(pattern.test(phone)).toBe(true);
    for (const phone of ["12345", "abc no telefono", "(+-) 12 3", "1".repeat(21)]) expect(pattern.test(phone)).toBe(false);
  });

  it("deshabilitado no envía", async () => {
    mount(false);
    await submit();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(host.textContent).toContain(PLATFORM_TEXTS.formDisabled);
  });
});
