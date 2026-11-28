import { cookies, headers } from "next/headers"

export interface CurrentUser {
  id: string
  email: string
}

/**
 * The signed-in User, checked server-side through `GET /api/auth/me` with the
 * request's session cookie; null when the session isn't valid.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const cookieStore = await cookies()
  const headerList = await headers()
  const host = headerList.get("host")
  const protocol = headerList.get("x-forwarded-proto") ?? "http"

  const response = await fetch(`${protocol}://${host}/api/auth/me`, {
    headers: { cookie: cookieStore.toString() },
    cache: "no-store",
  })

  if (!response.ok) {
    return null
  }

  return response.json() as Promise<CurrentUser>
}
