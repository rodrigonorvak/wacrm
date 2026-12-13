"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/errors/error-screen";

export default function GlobalError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-background font-sans text-foreground">
        <ErrorScreen error={error} retry={unstable_retry} />
      </body>
    </html>
  );
}
