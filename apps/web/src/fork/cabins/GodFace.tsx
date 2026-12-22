import { useId, type ReactNode } from "react";
import { GODS, type GodId } from "./cabins";

export const GOD_ART: Readonly<
  Record<GodId, { readonly light: string; readonly dark: string; readonly glyph: ReactNode }>
> = {
  aphrodite: {
    light: "#f0a3c4",
    dark: "#a34a76",
    glyph: (
      <>
        <path d="M9 35c6 1.500 9-1 10.500-4C13 27.500 10.500 21 12 14c6.500 2 12.500 6 15 12 1-4 4-6.500 8-6 2 .3 3.300 1.200 4 2.600l3 1.700-3.300 1.400C38.500 34 32 39.500 23.500 39.500 17 39.500 12 38 9 35z" />
      </>
    ),
  },
  anubis: {
    light: "#6fc7d2",
    dark: "#1f6872",
    glyph: (
      <>
        <path
          fillRule="evenodd"
          d="M12.500 11c4.500 3 7 6.500 8 10.500h7c1-4 3.500-7.500 8-10.500 1 7-.5 13-3.500 17.500L27.500 39 24 42.500 20.500 39 16 28.500C13 24 11.500 18 12.500 11zM18.500 26.500l4 3.500v-1.800zM29.500 26.500l-4 3.500v-1.800z"
        />
      </>
    ),
  },
  hephaestus: {
    light: "#eba06a",
    dark: "#8f4a1f",
    glyph: (
      <>
        <g transform="rotate(38 24 27)">
          <path d="M11 14h21c3 0 5 2 6 5.500h-6V25H11z" />
          <rect x="19.500" y="26" width="6" height="17" rx="2" />
        </g>
      </>
    ),
  },
  pluto: {
    light: "#c09ae8",
    dark: "#603a8c",
    glyph: (
      <>
        <path
          fillRule="evenodd"
          d="M24 14a13.500 13.500 0 1 1 0 27 13.500 13.500 0 0 1 0-27zm-6.500 6v5.500c0 3 2 5 5 5.600V36h3v-4.900c3-.6 5-2.600 5-5.600V20h-3v5.500c0 1.800-1.200 2.800-3.500 2.800s-3.500-1-3.500-2.800V20z"
        />
      </>
    ),
  },
  hermes: {
    light: "#86c3f7",
    dark: "#2b5f95",
    glyph: (
      <>
        <path d="M7 13c7 0 13 2 17 8v7h-5c-3 0-5.500-1.500-6.800-4H15c-3.500-.8-5.800-3-6.600-6H12c-2.800-1-4.500-2.700-5-5z" />
        <path d="M26 22h7l2 6c1 2.500 3 3.500 6 4.200 2 .5 3 2 3 4.300H15V31h7c2.500-1.500 4-5 4-9z" />
        <rect x="15" y="38" width="29" height="3.500" rx="1.700" />
      </>
    ),
  },
};

export function GodFace({ god, size = 22 }: { readonly god: GodId; readonly size?: number }) {
  const gradient = useId();
  const art = GOD_ART[god];
  return (
    <svg
      data-god-face=""
      className="shrink-0 text-white"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      role="img"
      aria-label={GODS[god].name}
    >
      <defs>
        <linearGradient id={gradient} x2=".4" y2="1">
          <stop stopColor={art.light} />
          <stop offset="1" stopColor={art.dark} />
        </linearGradient>
      </defs>
      <path
        d="M21.300 2.200a5 5 0 0 1 5.400 0L43 12.500a5 5 0 0 1 2.300 4.200V38a8 8 0 0 1-8 8H10.700a8 8 0 0 1-8-8V16.700A5 5 0 0 1 5 12.500z"
        fill={`url(#${gradient})`}
      />
      <g data-god-glyph="" fill="currentColor" transform="translate(1.200 2.600) scale(.95)">
        {art.glyph}
      </g>
    </svg>
  );
}
