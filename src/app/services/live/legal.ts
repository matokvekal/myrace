/**
 * Legal acceptance (client side of server/src/legal). Everything is off unless the server says
 * LEGAL_ACCEPTANCE_ENABLED; an older server, no connection or any error also means "off", so
 * nothing here can block the app.
 */
import { useEffect, useState } from "react";
import { api } from "./liveClient";
import { ACCOUNT_DOCUMENTS, LEGAL_VERSIONS, type LegalDocument } from "../../../shared/legal/versions";

export async function legalEnabled(): Promise<boolean> {
  try {
    return (await api<{ enabled?: boolean }>("GET", "/legal/config"))?.enabled === true;
  } catch {
    return false;
  }
}

export function useLegalEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    void legalEnabled().then((e) => live && setEnabled(e));
    return () => {
      live = false;
    };
  }, []);
  return enabled;
}

/** The documents this signed-in user still has to accept (empty when off or unknown). */
export async function legalRequired(): Promise<LegalDocument[]> {
  try {
    return (await api<{ required?: LegalDocument[] }>("GET", "/legal/status"))?.required ?? [];
  } catch {
    return [];
  }
}

export async function acceptLegal(context: "registration" | "renewal", language: "en" | "he", documents: readonly LegalDocument[] = ACCOUNT_DOCUMENTS) {
  for (const document of documents) {
    await api("POST", "/legal/acceptances", { document, version: LEGAL_VERSIONS[document], context, language });
  }
}

export const legalLanguage = (language: string | undefined): "en" | "he" => (language?.startsWith("he") ? "he" : "en");
