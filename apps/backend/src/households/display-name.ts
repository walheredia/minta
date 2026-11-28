/**
 * How a User is named in the app. Users don't give a name when they sign up,
 * so fall back to the local part of their email.
 */
export function displayName(user: { name: string | null; email: string }): string {
  const name = user.name?.trim();
  return name ? name : user.email.split('@')[0];
}
