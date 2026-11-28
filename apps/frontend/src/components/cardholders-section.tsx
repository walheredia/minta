"use client"

import { cn } from "cn"
import { useId, useState } from "react"
import { InlineNameEdit } from "@/components/inline-name-edit"
import { cardSurface } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Select } from "@/components/ui/select"
import type { Cardholder } from "@/lib/card-accounts"

interface CardholdersSectionProps {
  cardholders: Cardholder[]
  /** The Household's Users; linking is offered only when there is more than one. */
  members: { id: string; name: string }[]
  /** Saves a change; resolves false when it failed. */
  onUpdate: (cardholderId: string, change: { name?: string; userId?: string | null }) => Promise<boolean>
}

/** "Titulares": each Cardholder, renamable and linkable to a User of the Household. */
export function CardholdersSection({ cardholders, members, onUpdate }: CardholdersSectionProps) {
  const headingId = useId()
  const canLink = members.length > 1

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <h2 id={headingId} className="text-base font-semibold">
        Titulares
      </h2>
      <ul className={cn(cardSurface, "divide-y")}>
        {cardholders.map((cardholder) => (
          <CardholderRow
            key={cardholder.id}
            cardholder={cardholder}
            members={canLink ? members : null}
            onUpdate={(change) => onUpdate(cardholder.id, change)}
          />
        ))}
      </ul>
    </section>
  )
}

function CardholderRow({
  cardholder,
  members,
  onUpdate,
}: {
  cardholder: Cardholder
  members: { id: string; name: string }[] | null
  onUpdate: (change: { name?: string; userId?: string | null }) => Promise<boolean>
}) {
  const selectId = useId()
  const [linkError, setLinkError] = useState(false)

  async function handleLink(userId: string) {
    setLinkError(false)
    const linked = await onUpdate({ userId: userId === "" ? null : userId })
    if (!linked) setLinkError(true)
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <InlineNameEdit
        name={cardholder.name}
        value={cardholder.name}
        label="Nombre del titular"
        maxLength={120}
        onSave={(name) => onUpdate({ name })}
      >
        <span className="truncate text-sm font-medium">{cardholder.name}</span>
      </InlineNameEdit>
      {members && (
        <div className="flex flex-col gap-1.5 sm:items-end">
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
            <Label htmlFor={selectId} className="shrink-0 text-xs text-muted-foreground">
              Usuario de Minta
            </Label>
            <Select
              id={selectId}
              aria-label={`Usuario de Minta de ${cardholder.name}`}
              className="sm:w-48"
              value={cardholder.user?.id ?? ""}
              onChange={(event) => void handleLink(event.target.value)}
            >
              <option value="">Sin vincular</option>
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </Select>
          </div>
          {linkError && (
            <p role="alert" className="text-xs text-destructive">
              No pudimos vincularlo. Probá otra vez.
            </p>
          )}
        </div>
      )}
    </li>
  )
}
