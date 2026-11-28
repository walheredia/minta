import { AppHeader } from "@/components/app-header"

// Wraps the Tarjetas screen with the authenticated app shell.
export default function TarjetasLayout({ children }: LayoutProps<"/tarjetas">) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <AppHeader />
      {children}
    </div>
  )
}
