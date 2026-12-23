import type { Metadata, Viewport } from "next";
import { Montserrat } from "next/font/google";
import Script from "next/script";
import type { ReactNode } from "react";
import "./globals.css";

const montserrat = Montserrat({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font-montserrat" });

export const metadata: Metadata = {
  title: "ImensiAqua",
  description: "Заказ воды для кабинетов Imensitate",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  // Telegram's script writes theme variables to <html> before hydration.
  return (
    <html lang="ru" className={montserrat.variable} suppressHydrationWarning>
      <body className="font-sans">
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
        {children}
      </body>
    </html>
  );
}
