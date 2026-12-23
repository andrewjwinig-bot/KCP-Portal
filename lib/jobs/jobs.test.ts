import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { JOBS, cronMatches, previousFire } from "./schedule";
import { judgeJob } from "./watch";
import type { JobRun } from "./runStore";

describe("job list", () => {
  it("matches vercel.json exactly — a new cron cannot go unwatched", () => {
    const crons = JSON.parse(readFileSync("vercel.json", "utf8")).crons as { path: string; schedule: string }[];
    expect(JOBS.map((j) => `${j.path} ${j.schedule}`).sort()).toEqual(crons.map((c) => `${c.path} ${c.schedule}`).sort());
  });
  it("every job's route records its runs", () => {
    for (const j of JOBS) expect(readFileSync(`app${j.path}/route.ts`, "utf8")).toContain(`recordedJob("${j.path}"`);
  });
});

describe("cron", () => {
  it("matches ranges, lists and weekdays", () => {
    expect(cronMatches("10 13 * * 1-5", new Date("2026-12-10T13:10:00Z"))).toBe(true); // Thursday
    expect(cronMatches("10 13 * * 1-5", new Date("2026-12-12T13:10:00Z"))).toBe(false); // Saturday
    expect(cronMatches("45 12-23 * * *", new Date("2026-12-10T23:45:00Z"))).toBe(true);
    expect(cronMatches("45 12-23 * * *", new Date("2026-12-10T11:45:00Z"))).toBe(false);
  });
  it("finds the last fire", () => {
    expect(previousFire("0 13 * * 1", new Date("2026-12-10T15:00:00Z"))?.toISOString()).toBe("2026-12-07T13:00:00.000Z");
    expect(previousFire("7 5-10 * * *", new Date("2026-12-10T12:00:00Z"))?.toISOString()).toBe("2026-12-10T10:07:00.000Z");
  });
});

const job = JOBS.find((j) => j.id === "allocated-send")!; // 30 12 * * *, 300s
const run = (o: Partial<JobRun>): JobRun => ({ id: job.id, startedAt: "2026-12-15T12:30:05Z", finishedAt: "2026-12-15T12:31:00Z", ok: true, status: 200, error: null, durationMs: 55000, lastOkAt: null, ...o });
const now = new Date("2026-12-15T15:00:00Z");

describe("judgeJob", () => {
  it("ok when today's run finished", () => expect(judgeJob(job, run({}), now).state).toBe("ok"));
  it("missed when the last run is older than the last due time", () =>
    expect(judgeJob(job, run({ startedAt: "2026-12-14T12:30:05Z", finishedAt: "2026-12-14T12:31:00Z" }), now).state).toBe("missed"));
  it("missed when never recorded after recording began", () => expect(judgeJob(job, null, now).state).toBe("missed"));
  it("pending when due before recording began", () => expect(judgeJob(job, null, new Date("2026-12-10T15:00:00Z")).state).toBe("pending"));
  it("cut off: a start with no finish past the limit", () => expect(judgeJob(job, run({ finishedAt: null, ok: null }), now).state).toBe("cut-off"));
  it("still running inside the limit is not cut off", () =>
    expect(judgeJob(job, run({ finishedAt: null, ok: null }), new Date("2026-12-15T12:33:00Z")).state).not.toBe("cut-off"));
  it("slow: a run near its time limit", () => expect(judgeJob(job, run({ durationMs: 260_000 }), now).state).toBe("slow"));
  it("failed", () => expect(judgeJob(job, run({ ok: false, status: 500, error: "boom" }), now).text).toContain("boom"));
  it("not due yet today reads yesterday's run as ok", () =>
    expect(judgeJob(job, run({ startedAt: "2026-12-14T12:30:05Z" }), new Date("2026-12-15T12:40:00Z")).state).toBe("ok"));
});
