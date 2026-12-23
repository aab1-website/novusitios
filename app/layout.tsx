import "@fontsource-variable/nunito-sans";
import "@fontsource-variable/lora";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/source-serif-4";
import "./globals.css";
import { SITE_LOCALE } from "@novusitios/esquema";

// Documento fijo, igual para todos los comercios: el tema y el armazón los pone el layout de la ruta interna.
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang={SITE_LOCALE}>
      <body className="flex min-h-screen flex-col">{children}</body>
    </html>
  );
}
