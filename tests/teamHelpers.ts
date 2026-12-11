import { expect, type Page } from "@playwright/test";

/** TEAM in a real multi-user run: links join as viewer, then the owner ticks the roles in the table. */

/** The judge link made with the TEAM screen's own button (path only). The owner is on TEAM. */
export async function judgeLink(owner: Page): Promise<string> {
  await owner.getByTestId("judge-link-create").click();
  const url = owner.getByTestId("judge-link-url");
  await expect(url).toHaveValue(/\/invite\//);
  return new URL(await url.inputValue()).pathname;
}

/** An invitation TEAM has no control for (wave limit, email address): sent through the app's own client. */
export async function inviteByApi(owner: Page, raceUuid: string, body: Record<string, unknown>): Promise<string> {
  const url = await owner.evaluate(async ({ u, body }) => {
    const { team } = await import("/src/app/services/live/liveClient.ts");
    return (await team.invite(u, body)).invitations[0].url;
  }, { u: raceUuid, body });
  return new URL(url).pathname;
}

export const memberRow = (owner: Page, member: string) => owner.getByTestId("team-member").filter({ hasText: member });

/** Ticks one role for a judge who has joined, and waits until the server has saved it. */
export async function grantRole(owner: Page, raceUuid: string, member: string, column: "admin" | "start" | "finish" | "standings") {
  await owner.goto(`/race/${raceUuid}/team`);
  const row = memberRow(owner, member);
  await expect(row.getByTestId("team-viewer")).toBeChecked(); // everyone joins read-only
  const box = row.getByTestId(`team-${column}`);
  await box.click();
  await expect(box).toBeChecked();
  await expect(box).toBeEnabled(); // disabled while saving
  await owner.reload();
  await expect(memberRow(owner, member).getByTestId(`team-${column}`)).toBeChecked();
}
