import { ImageResponse } from "next/og";

// Next.js renders this and auto-injects <link rel="icon"> into <head>.
// Malybo mark: magenta disc, white drop with a square top-left corner,
// magenta "M" and the orange dot. Drawn as SVG so it stays sharp.

export const runtime = "edge";
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <svg width="180" height="180" viewBox="0 0 512 512">
        <circle cx="256" cy="256" r="256" fill="#e10a85" />
        <path d="M92 92H257A165 165 0 1 1 92 257Z" fill="#fafafa" />
        <path
          d="M178 328V190L257 296L336 190"
          fill="none"
          stroke="#e10a85"
          strokeWidth="58"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="333" cy="322" r="30" fill="#ffa90a" />
      </svg>
    ),
    { ...size },
  );
}
