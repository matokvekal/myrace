/**
 * Versions of the legal documents, shared by the app and the API.
 * A material change to a document = a new version here; signed-in users are then asked again
 * (only when the server has LEGAL_ACCEPTANCE_ENABLED).
 */
export const TERMS_VERSION = "2026-07-draft-3";
export const PRIVACY_VERSION = "2026-08-draft-1";
export const PUBLICATION_CONFIRMATION_VERSION = "2026-12-draft-1";
export const EXPERIMENTAL_VERSION = "2026-12-draft-1";

export const LEGAL_VERSIONS = {
  terms: TERMS_VERSION,
  privacy: PRIVACY_VERSION,
  publication: PUBLICATION_CONFIRMATION_VERSION,
  experimental: EXPERIMENTAL_VERSION,
} as const;

export type LegalDocument = keyof typeof LEGAL_VERSIONS;

/** What a signed-in user is asked to accept for ordinary use. */
export const ACCOUNT_DOCUMENTS = ["terms", "privacy"] as const;

/** The organizer's confirmation before a race becomes public. */
export const PUBLICATION_CONFIRMATION_TEXT = {
  en: "I confirm that I have obtained all legally required permissions to publish participant information, race results and images, including information relating to minors.",
  he: "אני מאשר/ת כי קיבלתי את כל ההרשאות הנדרשות על פי דין לפרסום פרטי המשתתפים, תוצאות המרוץ ותמונות, לרבות מידע הנוגע לקטינים.",
} as const;
