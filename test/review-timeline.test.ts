import { expect, it } from "vitest";
import { estimatedRate, loopTime, loopWindow, mediaTime, stepFrame } from "../lib/review-timeline";

it("loops around a comment and carries over the elapsed part of the next lap", () => {
  const range = loopWindow(5800, 11800)!;
  expect(range).toEqual({ start: 4300, end: 7300, label: "4.3–7.3 s" });
  expect(loopTime(7300, range)).toBe(4300);
  expect(loopTime(10450, range)).toBeCloseTo(4450);
});

it("keeps the replay window in the actual cut, including very short and long clips", () => {
  expect(loopWindow(11200, 11800)).toMatchObject({ start: 9700, end: 11800 });
  expect(loopWindow(0, 590)).toMatchObject({ start: 0, end: 590 });
  expect(loopWindow(0, 4012345)).toMatchObject({ start: 0, end: 1500 });
  expect(mediaTime(4000000, 4012345)).toBe(4000000);
  expect(loopWindow(undefined, 5000)).toBeUndefined();
  expect(loopWindow(1200, Infinity)).toBeUndefined();
  expect(loopWindow(1200, 0)).toBeUndefined();
});

it("steps whole frames including from EOF, and never advances past the last displayable frame", () => {
  expect(stepFrame(11800, -1, 10, 11800)).toBe(11600);
  expect(stepFrame(11700, 1, 10, 11800)).toBe(11700);
  expect(stepFrame(11700, -1, 10, 11800)).toBe(11600);
  expect(stepFrame(5749, 1, 10, 11800)).toBe(5800);
  expect(stepFrame(0, -1, 24, 6)).toBe(0);
  expect(stepFrame(0, 1, 0, 1000)).toBe(0);
});

it.each([24, 25, 30, 60, 24000 / 1001, 30000 / 1001, 60000 / 1001])(
  "does not accumulate millisecond rounding errors at %d fps", fps => {
    let time = 0;
    for (let i = 0; i < 1000; i++) time = stepFrame(time, 1, fps, 300000);
    expect(time).toBe(Math.ceil(1000000 / fps - 1e-7));
    for (let i = 0; i < 1000; i++) time = stepFrame(time, -1, fps, 300000);
    expect(time).toBe(0);
  },
);

it("infers cadence from presented frames, skips seeks and declines irregular samples", () => {
  const start = { presentedFrames: 5, mediaTime: .1 };
  expect(estimatedRate(start, { presentedFrames: 6, mediaTime: .2 })).toBeUndefined();
  expect(estimatedRate(start, { presentedFrames: 8, mediaTime: .4 })).toBe(10);
  expect(estimatedRate(start, { presentedFrames: 9, mediaTime: .2334667 })).toBe(30000 / 1001);
  expect(estimatedRate(start, { presentedFrames: 8, mediaTime: .06 })).toBeUndefined();
  expect(estimatedRate(start, { presentedFrames: 8, mediaTime: .78 })).toBeUndefined();
});
