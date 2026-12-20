/** The plain public link of the race being viewed: this page without TV/tab/theme parameters. */
export function plainShareUrl(href: string = typeof window !== "undefined" ? window.location.href : ""): string {
  try {
    const u = new URL(href);
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return href;
  }
}
