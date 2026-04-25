"use client"

import { useEffect, useRef, useState } from "react"
import Script from "next/script"
import { Card, CardContent } from "@/components/ui/card"

export default function Home() {
  const mapRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<any>(null)
  const [scriptLoaded, setScriptLoaded] = useState(false)

  useEffect(() => {
    if (!scriptLoaded || !mapRef.current || mapInstanceRef.current) return

    const maplibregl = (window as any).maplibregl
    if (!maplibregl) return

    const map = new maplibregl.Map({
      container: mapRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [-0.1276, 51.5074],
      zoom: 15.5,
      pitch: 45,
    })

    mapInstanceRef.current = map

    let animationId: number
    let rotating = true

    function rotateCamera(timestamp: number) {
      if (!rotating) return
      map.rotateTo((timestamp / 167) % 360, { duration: 0 })
      animationId = requestAnimationFrame(rotateCamera)
    }

    function stopRotation() {
      rotating = false
      if (animationId) cancelAnimationFrame(animationId)
    }

    map.on("mousedown", stopRotation)
    map.on("touchstart", stopRotation)
    map.on("wheel", stopRotation)

    map.on("load", () => {
      rotateCamera(0)

      const layers = map.getStyle().layers
      for (let i = 0; i < layers.length; i++) {
        if (layers[i].type === "symbol" && layers[i].layout["text-field"]) {
          map.removeLayer(layers[i].id)
        }
      }
    })

    return () => {
      stopRotation()
      map.remove()
      mapInstanceRef.current = null
    }
  }, [scriptLoaded])

  return (
    <>
      <Script
        src="https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.js"
        strategy="afterInteractive"
        onLoad={() => setScriptLoaded(true)}
      />
      <link
        rel="stylesheet"
        href="https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.css"
      />

      <main className="min-h-screen overflow-hidden bg-white px-4 py-8 sm:px-6 lg:px-8">
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_12%_18%,rgba(251,113,133,0.22),transparent_24%),radial-gradient(circle_at_82%_16%,rgba(251,191,36,0.2),transparent_22%),radial-gradient(circle_at_20%_78%,rgba(34,197,94,0.18),transparent_24%),radial-gradient(circle_at_78%_76%,rgba(59,130,246,0.2),transparent_26%),radial-gradient(circle_at_50%_48%,rgba(168,85,247,0.16),transparent_28%),linear-gradient(135deg,rgba(255,255,255,0.96)_0%,rgba(255,244,248,0.94)_18%,rgba(255,248,236,0.93)_36%,rgba(242,255,248,0.93)_56%,rgba(240,247,255,0.94)_76%,rgba(249,244,255,0.95)_100%)]" />
          <div className="absolute inset-0 opacity-[0.03] bg-noise" />
        </div>

        <section className="relative z-10 flex min-h-[calc(100vh-4rem)] items-center justify-center">
          <Card className="glass-bg w-full max-w-7xl rounded-[2rem] border-0 bg-transparent py-0 shadow-[var(--glass-shadow-lg)] overflow-hidden">
            <CardContent className="p-0">
              <div ref={mapRef} className="w-full h-[70vh] rounded-[2rem]" />
            </CardContent>
          </Card>
        </section>
      </main>
    </>
  )
}
