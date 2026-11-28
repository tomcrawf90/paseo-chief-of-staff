import { describe, expect, it } from "vitest";

import { parseWorkerReport, reportUrl } from "./worker-report";

describe("parseWorkerReport", () => {
  it("reads the status line at the end of the last message", () => {
    expect(parseWorkerReport("Opened the PR and CI is green.\n\ndone: PR https://github.com/o/r/pull/42")).toEqual({
      state: "done",
      text: "PR https://github.com/o/r/pull/42",
    });
  });

  it("accepts the spellings an agent drifts into", () => {
    expect(parseWorkerReport("**needs-decision:** keep the old API or remove it?")?.state).toBe("needs-decision");
    expect(parseWorkerReport("- blocked: tests need a DATABASE_URL")?.state).toBe("blocked");
    expect(parseWorkerReport("Status: paused: waiting for CI")?.state).toBe("paused");
    expect(parseWorkerReport("needs decision [key=api]: which way?")?.state).toBe("needs-decision");
    expect(parseWorkerReport("DONE: ready in branch cos/x")?.state).toBe("done");
  });

  it("ignores a status word earlier in the message", () => {
    expect(parseWorkerReport("done: the first part\n\nThen I kept going.\nStill more.\nAnd more.\nThe end.")).toBeNull();
  });

  it("is null for no message and for a message with no status line", () => {
    expect(parseWorkerReport(null)).toBeNull();
    expect(parseWorkerReport("I made some changes.")).toBeNull();
  });

  it("looks past a closing code fence", () => {
    expect(parseWorkerReport("```\nfailed: the build is red\n```")?.state).toBe("failed");
  });
});

describe("reportUrl", () => {
  it("finds the pull request and drops trailing punctuation", () => {
    expect(reportUrl("PR https://github.com/o/r/pull/42.")).toBe("https://github.com/o/r/pull/42");
    expect(reportUrl("ready in branch cos/x")).toBeNull();
  });
});
