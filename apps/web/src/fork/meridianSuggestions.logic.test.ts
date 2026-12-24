import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { type ThreadPullRequestLink } from "@t3tools/contracts/threadPullRequest";
import { describe, expect, it } from "vite-plus/test";

import {
  buildMeridianSuggestions,
  scopedMeridianThreads,
  type MeridianSuggestionThread,
} from "./meridianSuggestions.logic";

const ENVIRONMENT_ID = EnvironmentId.make("environment-render");
const OTHER_ENVIRONMENT_ID = EnvironmentId.make("environment-other");
const PROJECT_ID = ProjectId.make("project-render");
const OTHER_PROJECT_ID = ProjectId.make("project-other");
const ACTIVE_PROJECT_REF = { environmentId: ENVIRONMENT_ID, projectId: PROJECT_ID };
const AT = "2026-03-17T19:12:28.000Z";

function thread(
  id: string,
  overrides: Partial<MeridianSuggestionThread> = {},
): MeridianSuggestionThread {
  return {
    environmentId: ENVIRONMENT_ID,
    projectId: PROJECT_ID,
    id: ThreadId.make(id),
    title: id,
    latestUserMessageAt: AT,
    updatedAt: AT,
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    settledOverride: null,
    pullRequests: [],
    snoozedUntil: null,
    delegatedFrom: null,
    runtime: null,
    lineage: { parentThreadId: null, relationshipToParent: null, rootThreadId: ThreadId.make(id) },
    ...overrides,
  };
}

function pullRequest(
  number: number,
  options: { changedFiles?: number; failing?: boolean },
): ThreadPullRequestLink {
  return {
    host: "github.com",
    repository: "acme/app",
    number,
    url: `https://github.com/acme/app/pull/${number}`,
    source: "agent",
    linkedAt: AT,
    stack: null,
    snapshot: {
      state: "open",
      title: `Edit the new thread launchpad ${number}`,
      headBranch: `feat/meridian-${number}`,
      baseBranch: "main",
      isDraft: false,
      updatedAt: AT,
      syncedAt: AT,
      ...(options.changedFiles === undefined ? {} : { changedFiles: options.changedFiles }),
      checksState: options.failing ? "failing" : "passing",
    },
    ...(options.failing
      ? {
          watch: {
            startedAt: AT,
            headSha: null,
            failedChecks: ["test (web)", "unit"],
            passed: false,
            passedChecks: [],
            remarksThrough: AT,
            remarkIds: [],
            conflicting: false,
            wakes: 0,
          },
        }
      : {}),
  };
}

describe("meridianSuggestions", () => {
  it("scopes evidence to the active project and environment", () => {
    const inScope = thread("in-scope");
    const otherProject = thread("other-project", { projectId: OTHER_PROJECT_ID });
    const otherEnvironment = thread("other-environment", {
      environmentId: OTHER_ENVIRONMENT_ID,
    });
    const archived = thread("archived", { archivedAt: AT });
    const child = thread("child", {
      lineage: {
        parentThreadId: inScope.id,
        relationshipToParent: "subagent",
        rootThreadId: inScope.id,
      },
    });
    const deleted = thread("deleted", { deletedAt: AT });

    expect(
      scopedMeridianThreads(
        [inScope, otherProject, otherEnvironment, archived, deleted, child],
        ACTIVE_PROJECT_REF,
      ).map((entry) => entry.id),
    ).toEqual([inScope.id]);

    expect(scopedMeridianThreads([inScope, otherProject], null)).toEqual([]);
  });

  it("builds resume, failing check and recent edit suggestions from recorded state", () => {
    const unfinished = thread("unfinished", { title: "Finish the composer layout" });
    const failing = thread("failing", {
      title: "Repair the check suite",
      latestUserMessageAt: "2026-03-17T19:20:00.000Z",
      settledAt: AT,
      settledOverride: "settled",
      pullRequests: [pullRequest(13, { failing: true })],
    });
    const edited = thread("edited", {
      latestUserMessageAt: "2026-03-17T19:30:00.000Z",
      settledAt: AT,
      settledOverride: "settled",
      pullRequests: [pullRequest(12, { changedFiles: 3 })],
    });

    const suggestions = buildMeridianSuggestions(
      scopedMeridianThreads([unfinished, failing, edited], ACTIVE_PROJECT_REF),
      Date.parse("2026-03-17T21:12:28.000Z"),
    );

    expect(suggestions.unfinished).toBe(unfinished);
    expect(suggestions.failure?.number).toBe(13);
    expect(suggestions.edits?.number).toBe(12);
    expect(
      buildMeridianSuggestions([edited], Date.parse("2026-04-01T00:00:00Z")).edits,
    ).toBeUndefined();
    expect(buildMeridianSuggestions([edited], Date.parse(AT), true).edits).toBeUndefined();
  });

  it("ignores snoozed threads, resolved checks and merged pull requests", () => {
    const failing = pullRequest(15, { failing: true, changedFiles: 2 });
    if (!failing.snapshot) throw new Error("Expected snapshot");
    const hidden = thread("hidden", {
      snoozedUntil: "2027-01-01T00:00:00Z",
      pullRequests: [failing],
    });
    const done = thread("done", {
      settledAt: AT,
      pullRequests: [
        { ...failing, snapshot: { ...failing.snapshot, state: "merged" } },
        { ...failing, snapshot: { ...failing.snapshot, checksState: "passing", changedFiles: 0 } },
      ],
    });
    expect(buildMeridianSuggestions([hidden, done], Date.parse(AT))).toEqual({
      unfinished: undefined,
      failure: undefined,
      edits: undefined,
    });
  });
});
