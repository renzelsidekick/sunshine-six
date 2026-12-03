import type { Config } from "@netlify/functions";
import { scheduledSheetSync } from "./api.mts";

// Pushes any queued changes to the Google Sheet. Runs every 10 minutes (UTC schedule; timezone doesn't matter here).
export default async () => {
  const r = await scheduledSheetSync();
  console.log("sheet sync", JSON.stringify(r));
};

export const config: Config = { schedule: "*/10 * * * *" };
