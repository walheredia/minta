"use client"

import { useId, useState, type FormEvent, type ReactNode } from "react"
import { CircleAlert, Pencil } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface InlineNameEditProps {
  /** What is shown while not editing. */
  name: string
  /** The field's starting value (an alias may be empty while a name is shown). */
  value: string
  /** The field's visible label ("Nombre de la cuenta"). */
  label: string
  placeholder?: string
  maxLength: number
  /** Whether an empty value is accepted (it clears an alias). */
  allowEmpty?: boolean
  /** Saves the value; resolves false when it couldn't be saved. */
  onSave: (value: string) => Promise<boolean>
  /** How the name is rendered while not editing. */
  children: ReactNode
}

/**
 * A name with a pencil button that turns it into a field with "Guardar" and
 * "Cancelar" in place. Used for Card Account aliases and Cardholder names.
 */
export function InlineNameEdit({
  name,
  value,
  label,
  placeholder,
  maxLength,
  allowEmpty = false,
  onSave,
  children,
}: InlineNameEditProps) {
  const fieldId = useId()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function startEditing() {
    setDraft(value)
    setError(null)
    setEditing(true)
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const trimmed = draft.trim()
    if (!trimmed && !allowEmpty) {
      setError("Escribí un nombre.")
      return
    }
    if (trimmed === value.trim()) {
      setEditing(false)
      return
    }
    setSaving(true)
    const saved = await onSave(trimmed)
    setSaving(false)
    if (saved) {
      setEditing(false)
    } else {
      setError("No pudimos guardar el nombre. Probá otra vez.")
    }
  }

  if (!editing) {
    return (
      <div className="flex min-w-0 items-center gap-1">
        {children}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-10 shrink-0 text-muted-foreground pointer-fine:size-8"
          aria-label={`Cambiar el nombre de ${name}`}
          onClick={startEditing}
        >
          <Pencil />
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="flex w-full flex-col gap-2" noValidate>
      <Label htmlFor={fieldId} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={fieldId}
          autoFocus
          value={draft}
          placeholder={placeholder}
          maxLength={maxLength}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setEditing(false)
          }}
        />
        <div className="flex gap-2">
          <Button type="submit" size="lg" disabled={saving} className="flex-1 sm:flex-none">
            Guardar
          </Button>
          <Button
            type="button"
            size="lg"
            variant="ghost"
            className="flex-1 sm:flex-none"
            onClick={() => setEditing(false)}
          >
            Cancelar
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
          <CircleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </form>
  )
}
