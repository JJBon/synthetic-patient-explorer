import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { DataProvider } from "@/components/DataProvider";
import { Banner, Footer, Nav } from "@/components/Chrome";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Synthetic Patient Explorer",
  description:
    "Four fictional providers of one synthetic patient, reconciled by Concilium; you resolve the conflicts. Synthetic data, not medical advice.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:bg-background focus:p-2">
          Skip to content
        </a>
        <Banner />
        <Nav />
        <DataProvider>
          <main id="main" className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
            {children}
          </main>
        </DataProvider>
        <Footer />
      </body>
    </html>
  );
}
