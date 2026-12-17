import { NextResponse } from "next/server";

/** The release this server is running, compared by open tabs (see AutoUpdate). */
export function GET() {
  return NextResponse.json({ version: process.env.NEXT_PUBLIC_APP_VERSION ?? "" });
}
