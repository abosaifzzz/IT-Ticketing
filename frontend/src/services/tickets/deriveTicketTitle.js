// The API still requires a title; employees enter only a description.
// The description is optional, so an empty one falls back to the fault category name.
export function deriveTicketTitle(description, fallback = '') {
  const clean = (text) => String(text ?? '').trim().normalize('NFC').replace(/\s+/g, ' ').slice(0, 200).trim()
  return clean(description) || clean(fallback)
}
