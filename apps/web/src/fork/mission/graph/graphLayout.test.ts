import { describe, expect, it } from "vite-plus/test";

import type { MissionThread } from "../model";
import { layoutGraph, shortTitles } from "./graphLayout";

describe("shortTitles", () => {
  it("drops the prefix most agents share and keeps the rest whole", () => {
    expect(
      shortTitles(["App step 0: base", "App 3: Review", "App: combined review", "Motion: menus"]),
    ).toEqual(["Step 0: base", "3: Review", "Combined review", "Motion: menus"]);
  });

  it("never leaves an empty label", () => {
    expect(shortTitles(["Fix", "Fix", "Fix"])).toEqual(["Fix", "Fix", "Fix"]);
  });
});

describe("layoutGraph", () => {
  it("sends work to every reviewer and every reviewer back to the main thread", () => {
    const agent = (key: string, outcome = "done") =>
      ({ key, title: key, state: "settled", outcome }) as MissionThread;
    const { edges } = layoutGraph(
      [
        { steps: [[agent("dead", "stopped")]], reviewers: [], followsReview: false },
        {
          steps: [[agent("a"), agent("b")]],
          reviewers: [agent("r1"), agent("r2")],
          followsReview: false,
        },
        { steps: [[agent("fix")]], reviewers: [], followsReview: true },
      ],
      600,
    );
    expect(edges.map((edge) => `${edge.from}>${edge.to}:${edge.kind}`)).toEqual([
      "main:0>dead:ended",
      "main:0>a:flow",
      "main:0>b:flow",
      "a>waist:review:202:review",
      "b>waist:review:202:review",
      "waist:review:202>r1:review",
      "waist:review:202>r2:review",
      "r1>fix:fix",
      "r2>fix:fix",
      "fix>end:return",
    ]);
  });
});
