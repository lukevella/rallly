"use client";

import { cn } from "@rallly/ui";
import createGlobe from "cobe";
import * as React from "react";

const cities = [
  {
    id: "london",
    name: "London",
    timeZone: "Europe/London",
    location: [51.5074, -0.1278],
  },
  {
    id: "new-york",
    name: "New York",
    timeZone: "America/New_York",
    location: [40.7128, -74.006],
  },
  {
    id: "sao-paulo",
    name: "São Paulo",
    timeZone: "America/Sao_Paulo",
    location: [-23.5505, -46.6333],
  },
  {
    id: "tokyo",
    name: "Tokyo",
    timeZone: "Asia/Tokyo",
    location: [35.6762, 139.6503],
  },
  {
    id: "sydney",
    name: "Sydney",
    timeZone: "Australia/Sydney",
    location: [-33.8688, 151.2093],
  },
] as const;

const [london, ...others] = cities;

// Indigo 600, the brand primary
const PRIMARY: [number, number, number] = [0.31, 0.27, 0.9];

/** Decorative rotating globe with live local times pinned to a few cities */
export function GlobeGraphic({
  locale,
  className,
}: {
  locale: string;
  className?: string;
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = React.useState(false);
  const [now, setNow] = React.useState<Date>();

  React.useEffect(() => {
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let reduceMotion = motionQuery.matches;
    const onMotionChange = (e: MediaQueryListEvent) => {
      reduceMotion = e.matches;
    };
    motionQuery.addEventListener("change", onMotionChange);
    const dpr = Math.min(window.devicePixelRatio, 2);
    let size = canvas.offsetWidth;
    // Start with London facing the viewer
    let phi = 4.7;
    let visible = true;

    // cobe scales the drawing buffer by devicePixelRatio itself
    const globe = createGlobe(canvas, {
      devicePixelRatio: dpr,
      width: size,
      height: size,
      phi,
      theta: 0.25,
      dark: 0,
      diffuse: 1.2,
      mapSamples: 16000,
      mapBrightness: 6,
      baseColor: [1, 1, 1],
      markerColor: PRIMARY,
      glowColor: [0.94, 0.94, 0.96],
      markers: cities.map(({ id, location }) => ({
        id,
        location: [location[0], location[1]],
        size: 0.05,
      })),
      arcs: others.map(({ id, location }) => ({
        id,
        from: [london.location[0], london.location[1]],
        to: [location[0], location[1]],
      })),
      arcColor: PRIMARY,
      arcWidth: 0.5,
      arcHeight: 0.3,
      markerElevation: 0.02,
    });

    let frame = 0;
    const tick = () => {
      if (visible && !reduceMotion) {
        phi += 0.003;
        globe.update({ phi });
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);

    const resize = new ResizeObserver(() => {
      size = canvas.offsetWidth;
      globe.update({ width: size, height: size });
    });
    resize.observe(canvas);

    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
    });
    intersection.observe(canvas);

    setReady(true);

    return () => {
      window.cancelAnimationFrame(frame);
      motionQuery.removeEventListener("change", onMotionChange);
      resize.disconnect();
      intersection.disconnect();
      globe.destroy();
    };
  }, []);

  const time = (timeZone: string) =>
    now
      ? new Intl.DateTimeFormat(locale, {
          hour: "numeric",
          minute: "2-digit",
          timeZone,
        }).format(now)
      : null;

  return (
    <div
      aria-hidden="true"
      className={cn("relative aspect-square w-full", className)}
    >
      <canvas
        ref={canvasRef}
        className={cn(
          "size-full transition-opacity duration-700",
          ready ? "opacity-100" : "opacity-0",
        )}
      />
      <div className="hidden supports-[anchor-name:--a]:contents">
        {cities.map(({ id, name, timeZone }) => (
          <div
            key={id}
            className="absolute mb-2 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-gray-700 text-xs shadow-sm ring-1 ring-gray-200 transition-opacity duration-300"
            style={
              {
                positionAnchor: `--cobe-${id}`,
                bottom: "anchor(top)",
                left: "anchor(center)",
                opacity: `var(--cobe-visible-${id}, 0)`,
              } as React.CSSProperties
            }
          >
            {name}
            {now ? (
              <span className="ml-1.5 text-gray-500 tabular-nums">
                {time(timeZone)}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
