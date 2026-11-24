import { z } from 'zod';

/**
 * Whiteboard shapes as stored in the room document (`shapes` Y.Map, keyed by id, ordered by the
 * `zorder` Y.Array). Colors are palette names, not hex values, so every client renders them in the
 * current theme. Shapes are validated on read; unknown or malformed entries are ignored.
 */

export const BOARD_COLORS = ['ink', 'blue', 'red', 'green', 'orange', 'purple', 'gray'] as const;
export type BoardColor = (typeof BOARD_COLORS)[number];

export const STROKE_WIDTHS = [1, 2, 4, 8] as const;

export const SHAPE_ID_PATTERN = /^shp_[a-z0-9]{4,24}$/;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_PATH_POINTS = 4000;
const COORD_LIMIT = 1_000_000;

const coord = z.number().min(-COORD_LIMIT).max(COORD_LIMIT);
const size = z.number().min(0).max(COORD_LIMIT);

const base = {
  id: z.string().regex(SHAPE_ID_PATTERN),
  stroke: z.enum(BOARD_COLORS),
  strokeWidth: z.number().min(0.5).max(24),
  /** User id of the creator. */
  author: z.string().max(64),
};

const fill = z.union([z.enum(BOARD_COLORS), z.literal('none')]);

export const RectShapeSchema = z.object({
  ...base,
  type: z.literal('rect'),
  x: coord,
  y: coord,
  w: size,
  h: size,
  fill,
});
export const EllipseShapeSchema = z.object({
  ...base,
  type: z.literal('ellipse'),
  x: coord,
  y: coord,
  w: size,
  h: size,
  fill,
});
export const LineShapeSchema = z.object({
  ...base,
  type: z.literal('line'),
  x1: coord,
  y1: coord,
  x2: coord,
  y2: coord,
  /** Draw an arrowhead at (x2, y2). */
  arrow: z.boolean().default(false),
});
export const TextShapeSchema = z.object({
  ...base,
  type: z.literal('text'),
  x: coord,
  y: coord,
  text: z.string().max(MAX_TEXT_LENGTH),
  fontSize: z.number().min(8).max(96),
});
export const PathShapeSchema = z.object({
  ...base,
  type: z.literal('path'),
  /** Flat [x0, y0, x1, y1, ...] list. */
  points: z
    .array(coord)
    .min(2)
    .max(MAX_PATH_POINTS * 2)
    .refine((p) => p.length % 2 === 0, 'points must come in x, y pairs'),
});

export const ShapeSchema = z.discriminatedUnion('type', [
  RectShapeSchema,
  EllipseShapeSchema,
  LineShapeSchema,
  TextShapeSchema,
  PathShapeSchema,
]);

export type Shape = z.infer<typeof ShapeSchema>;
export type RectShape = z.infer<typeof RectShapeSchema>;
export type EllipseShape = z.infer<typeof EllipseShapeSchema>;
export type LineShape = z.infer<typeof LineShapeSchema>;
export type TextShape = z.infer<typeof TextShapeSchema>;
export type PathShape = z.infer<typeof PathShapeSchema>;
export type ShapeType = Shape['type'];

/** Validate an untrusted value from the shared document. Returns null for anything invalid. */
export function parseShape(value: unknown): Shape | null {
  const result = ShapeSchema.safeParse(value);
  return result.success ? result.data : null;
}

/** New random shape id, e.g. "shp_k3x9q2a7". */
export function newShapeId(random: () => number = Math.random): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let id = 'shp_';
  for (let i = 0; i < 10; i++) id += alphabet[Math.floor(random() * alphabet.length)] ?? 'a';
  return id;
}
