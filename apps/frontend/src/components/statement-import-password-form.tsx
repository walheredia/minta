"use client"

import { CircleAlert } from "lucide-react"
import { useId, useState, type FormEvent } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const EMPTY_PASSWORD_MESSAGE = "Escribí la contraseña del PDF."

interface StatementImportPasswordFormProps {
  /** Resolves to the error to show, or null once the import resumes. */
  onSubmit: (password: string) => Promise<string | null>
}

/**
 * The password field of a status card whose PDF is encrypted. The password
 * goes straight to the backend and is cleared from the field afterwards.
 */
export function StatementImportPasswordForm({ onSubmit }: StatementImportPasswordFormProps) {
  const id = useId()
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password === "") {
      setError(EMPTY_PASSWORD_MESSAGE)
      return
    }
    setSubmitting(true)
    const failure = await onSubmit(password)
    setSubmitting(false)
    if (failure) {
      setPassword("")
      setError(failure)
    }
  }

  const errorId = `${id}-error`
  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="mt-2 flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs text-foreground">
        Contraseña del PDF
      </Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="password"
          autoComplete="off"
          value={password}
          disabled={submitting}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(event) => {
            setPassword(event.target.value)
            if (error) setError(null)
          }}
          className="flex-1"
        />
        <Button type="submit" size="lg" disabled={submitting} className="shrink-0">
          {submitting ? "Abriendo…" : "Abrir"}
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="flex items-center gap-1.5 text-destructive">
          <CircleAlert aria-hidden className="size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </form>
  )
}
