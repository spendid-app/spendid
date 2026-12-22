/** A point or a displacement, in pixels of the square that is kept. */
export interface Offset {
  x: number;
  y: number;
}

/** Sides of an image, in its own pixels. */
export interface ImageSides {
  width: number;
  height: number;
}

/** How a photo is framed in the square that is kept of it. */
export interface PhotoFrame {
  /** 1 shows as much of the photo as the square holds. */
  zoom: number;
  /** Clockwise quarter turns, from 0 to 3. */
  quarterTurns: number;
  /** From the center of the square to the center of the photo. */
  offset: Offset;
}

/** Which way a quarter turn goes: 1 clockwise, -1 the other way. */
export type TurnDirection = 1 | -1;

/** The photo as it is first shown: whole on its shorter side, upright, centered. */
export const INITIAL_FRAME: PhotoFrame = { zoom: 1, quarterTurns: 0, offset: { x: 0, y: 0 } };

/** Size of a pixel of the photo in the square, which its shorter side fills at a zoom of 1. */
function scaleOf({ width, height }: ImageSides, zoom: number, side: number): number {
  return (side / Math.min(width, height)) * zoom;
}

function within(value: number, limit: number): number {
  return Math.min(Math.max(value, -limit), limit);
}

/** The frame with its offset brought back to where the photo still covers the whole square. */
function covering(image: ImageSides, frame: PhotoFrame, side: number): PhotoFrame {
  const scale = scaleOf(image, frame.zoom, side);
  const upright = frame.quarterTurns % 2 === 0;
  const width = (upright ? image.width : image.height) * scale;
  const height = (upright ? image.height : image.width) * scale;

  return {
    ...frame,
    offset: { x: within(frame.offset.x, (width - side) / 2), y: within(frame.offset.y, (height - side) / 2) },
  };
}

/** The frame once the photo is dragged, as far as it still covers the square. */
export function movedFrame(image: ImageSides, frame: PhotoFrame, by: Offset, side: number): PhotoFrame {
  return covering(image, { ...frame, offset: { x: frame.offset.x + by.x, y: frame.offset.y + by.y } }, side);
}

/** The frame at another zoom, around the same part of the photo. */
export function zoomedFrame(image: ImageSides, frame: PhotoFrame, zoom: number, side: number): PhotoFrame {
  const ratio = zoom / frame.zoom;

  return covering(image, { ...frame, zoom, offset: { x: frame.offset.x * ratio, y: frame.offset.y * ratio } }, side);
}

/** The frame a quarter turn further, around the same part of the photo. */
export function turnedFrame({ zoom, quarterTurns, offset }: PhotoFrame, direction: TurnDirection): PhotoFrame {
  const { x, y } = offset;

  return {
    zoom,
    quarterTurns: (quarterTurns + direction + 4) % 4,
    /* A subtraction rather than a negation, which would turn 0 into -0. */
    offset: direction === 1 ? { x: 0 - y, y: x } : { x: y, y: 0 - x },
  };
}

/** What drawing a frame asks of the context of a canvas. */
type FrameContext = Pick<
  CanvasRenderingContext2D,
  "clearRect" | "imageSmoothingQuality" | "save" | "translate" | "rotate" | "scale" | "drawImage" | "restore"
>;

/** Draws the part of a photo that its frame keeps, over a whole square canvas. */
export function drawFrame(context: FrameContext, image: ImageBitmap, frame: PhotoFrame, side: number): void {
  const scale = scaleOf(image, frame.zoom, side);

  context.clearRect(0, 0, side, side);
  context.save();
  /* The default quality skips most pixels of a large photo drawn small, which leaves it grainy. */
  context.imageSmoothingQuality = "high";
  context.translate(side / 2 + frame.offset.x, side / 2 + frame.offset.y);
  context.rotate((frame.quarterTurns * Math.PI) / 2);
  context.scale(scale, scale);
  context.drawImage(image, -image.width / 2, -image.height / 2);
  context.restore();
}
