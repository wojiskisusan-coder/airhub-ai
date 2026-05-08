import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import appCss from "../styles.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "AirHub — Secure realtime chat & calls" },
      { name: "description", content: "End-to-end encrypted messaging, voice and video calls." },
      { name: "theme-color", content: "#10b981" },
      { property: "og:title", content: "AirHub — Secure realtime chat & calls" },
      { name: "twitter:title", content: "AirHub — Secure realtime chat & calls" },
      { property: "og:description", content: "End-to-end encrypted messaging, voice and video calls." },
      { name: "twitter:description", content: "End-to-end encrypted messaging, voice and video calls." },
      { property: "og:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/08de9b6f-2937-4147-ad65-3b928e6bb82a/id-preview-3ef5a589--5dd7d4ba-59fc-47c2-9c6e-37ba670f4abb.lovable.app-1778211510560.png" },
      { name: "twitter:image", content: "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/08de9b6f-2937-4147-ad65-3b928e6bb82a/id-preview-3ef5a589--5dd7d4ba-59fc-47c2-9c6e-37ba670f4abb.lovable.app-1778211510560.png" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:type", content: "website" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head><HeadContent /></head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Outlet />
        <Toaster richColors position="top-center" />
      </AuthProvider>
    </QueryClientProvider>
  );
}
