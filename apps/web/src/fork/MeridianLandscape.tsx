import { useEffect, useRef } from "react";

export type MeridianPeriod = "dawn" | "day" | "dusk" | "night";
export type MeridianWeather = "clear" | "cloudy" | "rain" | "snow";

export interface MeridianLandscapeProps {
  period: MeridianPeriod;
  weather: MeridianWeather;
}

const BASE_PALETTES: Record<
  MeridianPeriod,
  readonly [string, string, string, string, string, string]
> = {
  dusk: ["#060d1c", "#142a4a", "#437496", "#eba889", "#192f47", "#081321"],
  dawn: ["#16152f", "#49375b", "#b86967", "#ffca80", "#633f56", "#1b1425"],
  night: ["#040b16", "#102531", "#347278", "#93d3be", "#1a3d46", "#07131b"],
  day: ["#12365a", "#22628e", "#69accc", "#fdd5a5", "#304e69", "#091320"],
};

const SKY_STOPS = [0, 0.39, 0.67, 0.79, 0.86, 1] as const;

function drawTerrain(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
  period: MeridianPeriod,
  weather: MeridianWeather,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  let seed = 34;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  const palette = [...BASE_PALETTES[period]];
  const wet = weather === "rain" || weather === "snow";
  if (weather !== "clear") {
    const clouds = {
      cloudy: ["#162338", "#364966", "#617790"],
      rain: ["#101b29", "#263852", "#40566d", "#788da3"],
      snow: ["#2c4058", "#506583", "#90a3b7", "#d2e1ec"],
    };
    const sky = period === "night" ? ["#080f20", "#142235", "#233652", "#53647b"] : clouds[weather];
    palette.splice(0, sky.length, ...sky);
  }

  const sy = height / 295;
  const y0 = height * 0.77;

  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  for (let i = 0; i < SKY_STOPS.length; i++) {
    skyGrad.addColorStop(SKY_STOPS[i]!, palette[i]!);
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  const starCount = period === "day" || weather !== "clear" ? 0 : Math.floor(width * 0.51);
  const starMaxY = height * 0.67;
  const starFadeY = height * 0.78;
  for (let j = 0; j < starCount; j++) {
    const x = rand() * width;
    const y = rand() * starMaxY;
    ctx.fillStyle = `rgba(235,248,255,${(0.1 + rand() * 0.75) * (1 - y / starFadeY)})`;
    ctx.beginPath();
    ctx.arc(x, y, rand() ** 4 * 0.88 + 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  if (!wet) {
    const mx = width * (width < 520 ? 0.88 : 0.77);
    const my = height * (width < 520 ? 0.18 : 0.3);
    const haloRadius = 69 * Math.min(sy, 1.35);
    const halo = ctx.createRadialGradient(mx, my, 4, mx, my, haloRadius);
    halo.addColorStop(0, "#e8f9ff25");
    halo.addColorStop(1, "#ffffff00");
    ctx.fillStyle = halo;
    ctx.fillRect(mx - haloRadius, my - haloRadius, haloRadius * 2, haloRadius * 2);

    if (period === "day" || period === "dawn") {
      ctx.fillStyle = "#ffe8bf";
      ctx.beginPath();
      ctx.arc(mx, my, 13, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = "#ffefcf";
      ctx.beginPath();
      ctx.arc(mx, my, 10, 0.35, 4.25);
      ctx.bezierCurveTo(mx - 10, my + 2, mx + 2, my + 9, mx + 10, my + 3);
      ctx.fill();
    }
  }

  if (weather !== "clear") {
    const cloudMaxY = height * 0.63;
    for (let j = 0; j < 80; j++) {
      const x = rand() * width;
      const y = rand() * cloudMaxY;
      const sz = 40 + rand() * 170;
      const fog = ctx.createRadialGradient(x, y, 0, x, y, sz);
      fog.addColorStop(0, weather === "rain" ? "#111f3044" : "#cbdff61a");
      fog.addColorStop(1, "#8298ac00");
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, 0.23);
      ctx.translate(-x, -y);
      ctx.fillStyle = fog;
      ctx.fillRect(x - sz, y - sz, sz * 2, sz * 2);
      ctx.restore();
    }
  }

  for (let j = 0; j < 65; j++) {
    const x = rand() * width;
    const y = height * 0.52 + rand() * height * 0.3;
    ctx.fillStyle = `rgba(250,223,204,${rand() * 0.13})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rand() * 104, rand() * 0.95, -0.04, 0, Math.PI * 2);
    ctx.fill();
  }

  for (let j = 0; j < 6; j++) {
    const pts: Array<[number, number]> = [];
    const off = rand() * 5;
    for (let x = 0; x <= width + 4; x += 2) {
      const u = x / width;
      const t = Math.abs(u - 0.5) * 2;
      let b = 0;
      for (let l = 1; l <= 64; l *= 2) {
        b +=
          (Math.sin((x * l) / 53 + off * l) * 15) / l ** 0.79 +
          (Math.sin((x * l) / 29 + off) * 6) / l;
      }
      pts.push([x, y0 + 12 * sy * j - ((j + 2) * 14 + 20) * sy * t ** 1.55 + b * sy * (0.38 + t)]);
    }

    ctx.beginPath();
    ctx.moveTo(0, height);
    for (const [x, y] of pts) {
      ctx.lineTo(x, y);
    }
    ctx.lineTo(width, height);
    ctx.fillStyle = palette[4]!;
    ctx.fill();
    ctx.fillStyle = `rgba(3,10,22,${0.12 + j * 0.15})`;
    ctx.fill();

    for (const [x, y] of pts) {
      if (j > 3 && rand() < 0.65) {
        ctx.fillStyle = "#060f1de6";
        const a = rand() * 12 * sy;
        ctx.beginPath();
        ctx.moveTo(x - 2, y + 2);
        ctx.lineTo(x, y - a);
        ctx.lineTo(x + 2, y + 2);
        ctx.fill();
      }
      if (j === 2 && rand() < 0.2) {
        ctx.fillStyle = "#ffd7a599";
        ctx.fillRect(x, y + (3 + rand() * 10) * sy, 1.4, 1);
      }
    }
  }

  const shadeStart = height * 0.64;
  const shade = ctx.createLinearGradient(0, shadeStart, 0, height * 1.35);
  shade.addColorStop(0, "#060e1900");
  shade.addColorStop(1, palette[5]!);
  ctx.fillStyle = shade;
  ctx.fillRect(0, shadeStart, width, height - shadeStart);

  if (wet) {
    const precipCount = Math.floor(width * 0.77);
    for (let j = 0; j < precipCount; j++) {
      const x = rand() * width;
      const y = rand() * height;
      ctx.beginPath();
      if (weather === "rain") {
        ctx.strokeStyle = `rgba(189,213,246,${rand() * 0.22})`;
        ctx.lineWidth = 0.65;
        const len = 4 + rand() * 15;
        ctx.moveTo(x, y);
        ctx.lineTo(x - len * 0.32, y + len);
        ctx.stroke();
      } else {
        ctx.fillStyle = `rgba(235,244,255,${rand() * 0.69})`;
        ctx.arc(x, y, 0.35 + rand() ** 3 * 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.globalCompositeOperation = "destination-in";
  const bottomFade = ctx.createLinearGradient(0, 0, 0, height);
  bottomFade.addColorStop(0, "rgba(0,0,0,1)");
  bottomFade.addColorStop(0.74, "rgba(0,0,0,1)");
  bottomFade.addColorStop(0.92, "rgba(0,0,0,0.45)");
  bottomFade.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = bottomFade;
  ctx.fillRect(0, 0, width, height);
}

export function MeridianLandscape({ period, weather }: MeridianLandscapeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps imperative 2D canvas and ResizeObserver synced with DOM dimensions and period/weather props
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let lastWidth = 0;
    let lastHeight = 0;
    let lastDpr = 0;

    const redraw = () => {
      const width = Math.round(canvas.clientWidth);
      const height = Math.round(canvas.clientHeight);
      if (width <= 0 || height <= 0) return;

      const dpr = Math.min(Math.max(canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1, 1), 2);
      if (width === lastWidth && height === lastHeight && dpr === lastDpr) return;

      lastWidth = width;
      lastHeight = height;
      lastDpr = dpr;
      drawTerrain(canvas, width, height, dpr, period, weather);
    };

    redraw();

    const view = canvas.ownerDocument.defaultView ?? window;
    let frame: number | null = null;
    const scheduleRedraw = () => {
      if (frame !== null) return;
      frame = view.requestAnimationFrame(() => {
        frame = null;
        redraw();
      });
    };

    const ResizeObserverCtor = view.ResizeObserver ?? ResizeObserver;
    const observer = new ResizeObserverCtor(scheduleRedraw);
    observer.observe(canvas);

    return () => {
      if (frame !== null) view.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [period, weather]);

  return <canvas ref={canvasRef} aria-hidden="true" className="block h-full w-full" />;
}
