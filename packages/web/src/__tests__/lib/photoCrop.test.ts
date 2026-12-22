import { describe, expect, test, vi } from "vitest";
import { drawFrame, INITIAL_FRAME, movedFrame, turnedFrame, zoomedFrame } from "../../lib/photoCrop";

const SIDE = 100;
/** Twice as wide as the square it fills. */
const LANDSCAPE = { width: 400, height: 200 };

test("a photo moves no further than where it still covers the square", () => {
  const moved = movedFrame(LANDSCAPE, INITIAL_FRAME, { x: 500, y: 500 }, SIDE);

  expect(moved.offset).toEqual({ x: 50, y: 0 });
});

test("a zoom keeps the same part at the center, and a zoom back covers the square again", () => {
  const moved = movedFrame(LANDSCAPE, INITIAL_FRAME, { x: -20, y: 0 }, SIDE);

  const closer = zoomedFrame(LANDSCAPE, moved, 2, SIDE);

  expect(closer.offset).toEqual({ x: -40, y: 0 });

  const farthest = movedFrame(LANDSCAPE, closer, { x: -500, y: 0 }, SIDE);

  expect(zoomedFrame(LANDSCAPE, farthest, 1, SIDE).offset).toEqual({ x: -50, y: 0 });
});

describe("a quarter turn", () => {
  const moved = movedFrame(LANDSCAPE, INITIAL_FRAME, { x: 30, y: 0 }, SIDE);

  test.each([
    ["clockwise", 1, 1, { x: 0, y: 30 }],
    ["the other way", -1, 3, { x: 0, y: -30 }],
  ] as const)("turns the offset with the photo, %s", (_case, direction, quarterTurns, offset) => {
    expect(turnedFrame(moved, direction)).toEqual({ zoom: 1, quarterTurns, offset });
  });

  test("swaps the way the photo can move", () => {
    const turned = turnedFrame(INITIAL_FRAME, 1);

    expect(movedFrame(LANDSCAPE, turned, { x: 500, y: 500 }, SIDE).offset).toEqual({ x: 0, y: 50 });
  });
});

test("draws the photo turned, at the size that fills the square, around its offset", () => {
  const context = {
    clearRect: vi.fn(),
    save: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    drawImage: vi.fn(),
    restore: vi.fn(),
    imageSmoothingQuality: "low" as ImageSmoothingQuality,
  };
  const image = { ...LANDSCAPE, close: vi.fn() };

  drawFrame(context, image, { ...INITIAL_FRAME, quarterTurns: 1 }, SIDE);

  expect(context.imageSmoothingQuality).toBe("high");
  expect(context.translate).toHaveBeenCalledWith(50, 50);
  expect(context.rotate).toHaveBeenCalledWith(Math.PI / 2);
  expect(context.scale).toHaveBeenCalledWith(0.5, 0.5);
  expect(context.drawImage).toHaveBeenCalledWith(image, -200, -100);
});
