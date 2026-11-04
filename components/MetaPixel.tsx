"use client";

// Carga el Meta Pixel (fbevents.js) y dispara PageView en la carga
// inicial y en cada cambio de ruta. El PageView inicial va DENTRO del
// script inline (junto con fbq('init', ...), sin carrera posible) en vez
// de dejarlo en manos de un useEffect — un componente de cliente puede
// montar antes de que termine de cargar un <Script strategy="afterInteractive">
// separado, y ese primer PageView se perdería en silencio (fbq() en
// lib/fbq.ts es un no-op seguro si window.fbq todavía no existe).
// PageViewTracker de abajo solo cubre los cambios de ruta DESPUÉS de esa
// primera carga — mismo patrón que ScrollMemory.tsx: useSearchParams
// exige un <Suspense> arriba en el árbol, así que el componente que usa
// el hook va envuelto acá mismo en vez de tocar app/layout.tsx.

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import Script from "next/script";
import { Suspense } from "react";
import { trackPageView } from "@/lib/fbq";

const PIXEL_ID = "1153323807252901";

function PageViewTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // El PageView de la carga inicial ya lo manda el script inline de más
  // abajo (junto con el init, sin carrera posible entre los dos). Este
  // efecto corre también al montar, así que sin este flag se mandaría un
  // PageView duplicado apenas entra alguien al sitio — se salta la
  // primera corrida y solo dispara en los cambios de ruta reales.
  const isFirstRun = useRef(true);

  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return;
    }
    trackPageView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, searchParams.toString()]);

  return null;
}

export default function MetaPixel() {
  return (
    <>
      <Script id="meta-pixel" strategy="afterInteractive">
        {`
          !function(f,b,e,v,n,t,s)
          {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
          n.callMethod.apply(n,arguments):n.queue.push(arguments)};
          if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
          n.queue=[];t=b.createElement(e);t.async=!0;
          t.src=v;s=b.getElementsByTagName(e)[0];
          s.parentNode.insertBefore(t,s)}(window,document,'script',
          'https://connect.facebook.net/en_US/fbevents.js');
          fbq('init', '${PIXEL_ID}');
          fbq('track', 'PageView');
        `}
      </Script>
      <noscript>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          height="1"
          width="1"
          style={{ display: "none" }}
          src={`https://www.facebook.com/tr?id=${PIXEL_ID}&ev=PageView&noscript=1`}
          alt=""
        />
      </noscript>
      <Suspense fallback={null}>
        <PageViewTracker />
      </Suspense>
    </>
  );
}
