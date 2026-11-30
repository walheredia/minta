import { CircleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"

/** Why a screen's data didn't load: no answer at all, or an answer that wasn't OK. */
export type LoadFailure = "network" | "server"

/**
 * Turns a fetch into a {@link LoadFailure}: a thrown request is the network,
 * a non-OK answer is the server.
 */
export async function loadJson<T>(request: () => Promise<Response>): Promise<{ data: T } | { failure: LoadFailure }> {
  let response: Response
  try {
    response = await request()
  } catch {
    return { failure: "network" }
  }
  if (!response.ok) return { failure: "server" }
  try {
    return { data: (await response.json()) as T }
  } catch {
    return { failure: "server" }
  }
}

interface LoadErrorProps {
  /** What didn't load, as a sentence: "No pudimos cargar tus tarjetas." */
  title: string
  failure: LoadFailure
  onRetry: () => void
}

/**
 * A screen whose data didn't load (DESIGN.md, "States"): what happened, why
 * in words the User can act on (their connection, or our side), and a retry.
 */
export function LoadError({ title, failure, onRetry }: LoadErrorProps) {
  return (
    <div
      role="alert"
      className="flex flex-col items-start gap-3 rounded-lg bg-destructive/10 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <span className="flex items-start gap-2 text-destructive">
        <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="font-medium">{title}</span>{" "}
          {failure === "network" ? "Revisá tu conexión y probá otra vez." : "Algo falló de nuestro lado. Probá otra vez."}
        </span>
      </span>
      <Button type="button" variant="outline" size="compact" className="text-foreground" onClick={onRetry}>
        Reintentar
      </Button>
    </div>
  )
}
