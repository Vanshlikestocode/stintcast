import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });

export const metadata: Metadata = {
  title: "Stintcast: every way a race could still go",
  description:
    "A race strategy engine that simulates thousands of futures for every lap, shows what would change the result, and publishes how well its forecasts have done.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} h-full antialiased`}>
      <body className="min-h-full">
        {children}
        <Toaster position="bottom-right" toastOptions={{ style: { background: "#f8f9f6", border: "1px solid #7c857f", color: "#15191c", borderRadius: 6 } }} />
      </body>
    </html>
  );
}
