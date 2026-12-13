import { ImageResponse } from "next/og";

// Next.js renders this at build time and auto-injects <link rel="icon">
// into <head>.
//
// Malybo mark: magenta disc, white rounded "M" (lighter first stroke)
// and the yellow dot at its foot. Drawn as SVG so it stays sharp.

export const runtime = "edge";
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#e10073",
          borderRadius: "50%",
        }}
      >
        <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
          <path
            d="M8 34V12"
            stroke="#ffd1e6"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <path
            d="M8 12L22 26L35 12V34"
            stroke="#ffffff"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="21.5" cy="35.5" r="4.2" fill="#f7b928" />
        </svg>
      </div>
    ),
    { ...size },
  );
}
