"use client"

import { useRouter } from "next/navigation"
import { CircleAlert } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useCredentialsForm } from "@/lib/use-credentials-form"

const GENERIC_ERROR = "No pudimos iniciar sesión. Probá otra vez."

// Dev-only prefill so local testing doesn't require retyping credentials.
// Values come from the gitignored apps/frontend/.env.local; never set in production.
const IS_DEV = process.env.NODE_ENV === "development"
const DEV_LOGIN_EMAIL = IS_DEV ? (process.env.NEXT_PUBLIC_DEV_LOGIN_EMAIL ?? "") : ""
const DEV_LOGIN_PASSWORD = IS_DEV ? (process.env.NEXT_PUBLIC_DEV_LOGIN_PASSWORD ?? "") : ""

function extractErrorMessages(body: unknown): string[] {
  const message = (body as { message?: unknown } | null)?.message

  if (typeof message === "string" && message.length > 0) {
    return [message]
  }

  return [GENERIC_ERROR]
}

export function LoginForm() {
  const router = useRouter()
  const { email, setEmail, password, setPassword, errors, status, handleSubmit } =
    useCredentialsForm({
      endpoint: "/api/auth/login",
      extractErrorMessages,
      networkErrorMessage: "Sin conexión con el servidor. Revisá tu internet y probá otra vez.",
      onSuccess: () => router.push("/gastos"),
      initialEmail: DEV_LOGIN_EMAIL,
      initialPassword: DEV_LOGIN_PASSWORD,
    })

  return (
    <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="login-email">Email</Label>
        <Input
          id="login-email"
          name="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="login-password">Contraseña</Label>
        <Input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>

      {errors.length > 0 && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>{errors[0]}</span>
        </p>
      )}

      <Button type="submit" size="lg" className="mt-2 w-full" disabled={status === "submitting"}>
        {status === "submitting" ? "Ingresando…" : "Ingresar"}
      </Button>
    </form>
  )
}
