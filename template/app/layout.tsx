import type React from "react"
import type { Metadata } from "next"
import { Suspense } from "react"
import "./globals.css"

export const metadata: Metadata = {
  title: "Template",
  description: "Map template",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-[#20172f]">
        <Suspense fallback={null}>
          {children}
        </Suspense>
      </body>
    </html>
  )
}
