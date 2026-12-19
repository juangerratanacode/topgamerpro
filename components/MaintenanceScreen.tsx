"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import Logo from "@/components/Logo";
import { WHATSAPP_NUMBER } from "@/lib/constants";

const DEFAULT_MESSAGE =
  "Estamos haciendo mejoras en la página para atenderte mejor.";

function Gear({ size, className, duration, reverse }: { size: number; className: string; duration: number; reverse?: boolean }) {
  return (
    <motion.svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={className}
      animate={{ rotate: reverse ? -360 : 360 }}
      transition={{ repeat: Infinity, ease: "linear", duration }}
      fill="currentColor"
      aria-hidden
    >
      <path d="M19.14 12.94a7.07 7.07 0 000-1.88l2.03-1.58a.5.5 0 00.12-.64l-1.92-3.32a.5.5 0 00-.6-.22l-2.39.96a7 7 0 00-1.62-.94l-.36-2.54a.5.5 0 00-.5-.42h-3.84a.5.5 0 00-.5.42l-.36 2.54a7 7 0 00-1.62.94l-2.39-.96a.5.5 0 00-.6.22L2.7 8.84a.5.5 0 00.12.64l2.03 1.58a7.07 7.07 0 000 1.88L2.82 14.52a.5.5 0 00-.12.64l1.92 3.32a.5.5 0 00.6.22l2.39-.96c.5.38 1.04.7 1.62.94l.36 2.54a.5.5 0 00.5.42h3.84a.5.5 0 00.5-.42l.36-2.54a7 7 0 001.62-.94l2.39.96a.5.5 0 00.6-.22l1.92-3.32a.5.5 0 00-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1112 8.5a3.5 3.5 0 010 7z" />
    </motion.svg>
  );
}

// Pantalla completa que tapa el header/footer del sitio. Consulta el estado
// cada 20 s y recarga sola cuando el admin apaga el modo mantenimiento.
export default function MaintenanceScreen() {
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [eta, setEta] = useState("");

  useEffect(() => {
    let alive = true;
    async function check() {
      try {
        const res = await fetch("/api/maintenance", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { enabled: boolean; message: string; eta: string };
        if (!alive) return;
        if (!data.enabled) {
          window.location.href = "/";
          return;
        }
        setMessage(data.message || DEFAULT_MESSAGE);
        setEta(data.eta || "");
      } catch {
        /* sin conexión: se reintenta en el próximo ciclo */
      }
    }
    check();
    const id = setInterval(check, 20000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const wa = `https://wa.me/${WHATSAPP_NUMBER.replace(/\D/g, "")}?text=${encodeURIComponent("Hola, vi que la página está en mantenimiento y necesito hacer una recarga.")}`;

  return (
    <div className="fixed inset-0 z-[9999] overflow-y-auto bg-[#05060F]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-cyan-500/20 blur-[120px]" />
        <div className="absolute bottom-[-120px] right-[-60px] h-[420px] w-[420px] rounded-full bg-amber-400/20 blur-[120px]" />
      </div>

      <div className="relative mx-auto flex min-h-full max-w-xl flex-col items-center justify-center px-6 py-12 text-center">
        <motion.div initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <Logo size="lg" />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.15, duration: 0.5 }}
          className="relative my-10 h-36 w-36"
        >
          <div className="absolute inset-0 rounded-full border border-white/10 bg-white/[0.03]" />
          <Gear size={84} className="absolute left-3 top-3 text-amber-400" duration={9} />
          <Gear size={56} className="absolute bottom-3 right-3 text-cyan-400" duration={6} reverse />
        </motion.div>

        <motion.h1
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.25, duration: 0.5 }}
          className="text-3xl font-extrabold leading-tight sm:text-4xl"
        >
          Estamos <span className="text-amber-400">mejorando</span> TopGamerPro
        </motion.h1>

        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35, duration: 0.5 }}
          className="mt-4 text-base text-slate-300"
        >
          {message}
        </motion.p>

        {eta && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.45, duration: 0.4 }}
            className="mt-5 rounded-full border border-amber-400/40 bg-amber-400/10 px-5 py-2 text-sm font-semibold text-amber-300"
          >
            Volvemos aproximadamente: {eta}
          </motion.div>
        )}

        <div className="mt-8 h-1.5 w-56 overflow-hidden rounded-full bg-white/10">
          <motion.div
            className="h-full w-1/3 rounded-full bg-gradient-to-r from-cyan-400 to-amber-400"
            animate={{ x: ["-100%", "300%"] }}
            transition={{ repeat: Infinity, duration: 1.6, ease: "easeInOut" }}
          />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.55, duration: 0.5 }}
          className="mt-10 w-full space-y-3"
        >
          <p className="text-sm text-slate-400">¿Necesitas una recarga urgente? Escríbenos y te atendemos por WhatsApp.</p>
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex w-full items-center justify-center rounded-xl bg-emerald-500 px-6 py-3 text-sm font-bold text-white transition hover:bg-emerald-400"
          >
            Escribir por WhatsApp
          </a>
          <div className="flex justify-center gap-5 pt-1 text-xs text-slate-400">
            <a href="https://www.tiktok.com/@somostopgamerpro" target="_blank" rel="noopener noreferrer" className="hover:text-white">
              TikTok @somostopgamerpro
            </a>
            <a href="https://www.instagram.com/topgamer.pro" target="_blank" rel="noopener noreferrer" className="hover:text-white">
              Instagram @topgamer.pro
            </a>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
