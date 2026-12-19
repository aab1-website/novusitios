import "@fontsource-variable/nunito-sans";
import "@fontsource-variable/lora";
import "@fontsource-variable/montserrat";
import "@fontsource-variable/source-serif-4";
import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "NovuSitios",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es-BO">
      <body>{children}</body>
    </html>
  );
}
