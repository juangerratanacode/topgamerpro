"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Turnstile, DEFAULT_SCRIPT_ID } from "@marsidev/react-turnstile";

const CLOUDFLARE_ORIGIN = "https://challenges.cloudflare.com";
// Tiempo máximo SIN ninguna señal de Cloudflare antes de reintentar. Cada
// señal reinicia la cuenta, así que una conexión lenta que avanza no se corta.
const STALL_TIMEOUT_MS = 12000;
const MAX_AUTO_RETRIES = 2;
// Con onGiveUp: espera total antes de dejar seguir sin verificación. No la
// reinician ni los reintentos ni las señales de Cloudflare.
const GIVE_UP_MS = 15000;

export interface TurnstileWidgetHandle {
  reset: () => void;
}

interface Props {
  siteKey: string;
  onTokenChange: (token: string | null) => void;
  size?: "normal" | "flexible";
  // Si se pasa, la verificación es opcional: cuando no se logra a tiempo se
  // avisa al padre para que deje continuar sin token.
  onGiveUp?: () => void;
}

// Envuelve el widget de Cloudflare para que un fallo de carga nunca deje un
// hueco vacío. La librería inyecta el script una sola vez y no reintenta: si
// esa descarga (o la del iframe del reto) fallaba, típico en un celular con
// poca señal, el cliente veía un espacio en blanco, sin ningún aviso, y el
// botón de confirmar pedido quedaba bloqueado hasta recargar la página.
const TurnstileWidget = forwardRef<TurnstileWidgetHandle, Props>(function TurnstileWidget(
  { siteKey, onTokenChange, size = "flexible", onGiveUp },
  ref
) {
  // Cambiar la key desmonta el widget y lo crea de cero.
  const [widgetKey, setWidgetKey] = useState(0);
  const [status, setStatus] = useState<"loading" | "visible" | "failed" | "skipped">("loading");
  const retriesRef = useRef(0);
  const settledRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();
  const onTokenChangeRef = useRef(onTokenChange);
  onTokenChangeRef.current = onTokenChange;
  const giveUpTimerRef = useRef<ReturnType<typeof setTimeout>>();
  const onGiveUpRef = useRef(onGiveUp);
  onGiveUpRef.current = onGiveUp;

  const clearGiveUp = useCallback(() => {
    clearTimeout(giveUpTimerRef.current);
    giveUpTimerRef.current = undefined;
  }, []);

  const armGiveUp = useCallback(() => {
    if (!onGiveUpRef.current || giveUpTimerRef.current || settledRef.current) return;
    giveUpTimerRef.current = setTimeout(() => {
      giveUpTimerRef.current = undefined;
      if (document.hidden) return;
      setStatus("skipped");
      onGiveUpRef.current?.();
    }, GIVE_UP_MS);
  }, []);

  useEffect(() => {
    armGiveUp();
    return clearGiveUp;
  }, [armGiveUp, clearGiveUp]);

  const restart = useCallback(() => {
    // Si el script nunca llegó a ejecutarse hay que quitar su etiqueta: la
    // librería no vuelve a pedirlo mientras exista una con ese id.
    if (!(window as { turnstile?: unknown }).turnstile) {
      document.getElementById(DEFAULT_SCRIPT_ID)?.remove();
    }
    settledRef.current = false;
    onTokenChangeRef.current(null);
    setStatus("loading");
    setWidgetKey((k) => k + 1);
  }, []);

  const restartFromZero = useCallback(() => {
    retriesRef.current = 0;
    clearGiveUp();
    restart();
    armGiveUp();
  }, [restart, clearGiveUp, armGiveUp]);

  useImperativeHandle(ref, () => ({ reset: restartFromZero }), [restartFromZero]);

  const armWatchdog = useCallback(() => {
    clearTimeout(timerRef.current);
    if (settledRef.current) return;
    timerRef.current = setTimeout(() => {
      // iOS congela la página si el cliente pasa a la app del banco; ese
      // rato no cuenta como fallo (al volver se rearma, ver más abajo).
      if (document.hidden) return;
      if (retriesRef.current < MAX_AUTO_RETRIES) {
        retriesRef.current += 1;
        restart();
      } else {
        setStatus("failed");
      }
    }, STALL_TIMEOUT_MS);
  }, [restart]);

  useEffect(() => {
    if (status === "failed" || status === "skipped") return;

    function handleMessage(event: MessageEvent) {
      // El iframe vive en un shadow root cerrado, no se puede inspeccionar:
      // que mande mensajes es la prueba de que sí cargó.
      if (event.origin !== CLOUDFLARE_ORIGIN) return;
      setStatus("visible");
      armWatchdog();
    }
    function handleVisibility() {
      if (document.hidden) return;
      armWatchdog();
      armGiveUp();
    }

    armWatchdog();
    window.addEventListener("message", handleMessage);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      clearTimeout(timerRef.current);
      window.removeEventListener("message", handleMessage);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [widgetKey, status, armWatchdog, armGiveUp]);

  function settle() {
    settledRef.current = true;
    clearTimeout(timerRef.current);
    clearGiveUp();
    setStatus("visible");
  }

  function unsettle() {
    settledRef.current = false;
    armWatchdog();
    armGiveUp();
  }

  if (status === "skipped") {
    return (
      <p role="status" className="w-full text-center text-sm text-brand-textMuted">
        No pudimos completar la verificación de seguridad, pero puedes enviar tu pedido igual.
      </p>
    );
  }

  if (status === "failed") {
    return (
      <div
        role="alert"
        className="w-full rounded-lg border border-brand-border bg-brand-surfaceLight p-4 text-center space-y-3"
      >
        <p className="text-sm text-brand-textMuted">
          No pudimos cargar la verificación de seguridad. Revisa tu conexión o desactiva el bloqueador de
          contenido, y vuelve a intentar.
        </p>
        <button
          type="button"
          onClick={restartFromZero}
          className="bg-brand-primary hover:bg-brand-primaryDark text-brand-bg text-sm font-bold px-5 py-2 rounded-full transition-colors"
        >
          Reintentar
        </button>
      </div>
    );
  }

  return (
    <div className="relative w-full flex justify-center">
      {status === "loading" && (
        <p
          role="status"
          className="absolute inset-0 flex items-center justify-center text-sm text-brand-textMuted pointer-events-none"
        >
          Cargando verificación de seguridad...
        </p>
      )}
      <Turnstile
        key={widgetKey}
        siteKey={siteKey}
        onWidgetLoad={armWatchdog}
        onBeforeInteractive={settle}
        onSuccess={(token) => {
          settle();
          retriesRef.current = 0;
          onTokenChange(token);
        }}
        onExpire={() => onTokenChange(null)}
        onError={(code) => {
          console.warn("Turnstile falló, código:", code);
          onTokenChange(null);
          unsettle();
        }}
        onAfterInteractive={unsettle}
        onUnsupported={() => {
          if (!onGiveUp) return setStatus("failed");
          clearGiveUp();
          setStatus("skipped");
          onGiveUp();
        }}
        options={{ theme: "dark", size }}
      />
    </div>
  );
});

export default TurnstileWidget;
