import { deltaE2000 } from "../color/ciede2000.ts";
import {
  hexToRgb,
  linearToLab,
  linearToRgb,
  rgbToHex,
  rgbToLinear,
  type Lab,
  type LinearRgb,
} from "../color/color-conversion.ts";
import type { Pencil, PencilCatalog } from "./pencil-catalog.ts";
import { PRESSURE_MODEL, type PressureModel } from "./pressure-model.ts";

/*
 * Pressure and layering, relative to pure white paper (linear RGB 1, 1, 1).
 *
 * - Full pressure is the catalog swatch.
 * - Light pressure is measured where the maker's chart shows it (Luminance),
 *   otherwise estimated from the full-pressure color (see estimateLightTint).
 * - Two-pencil layers are estimated by multiplying reflectances, as if each
 *   layer were a transparent filter over white paper. This is an unvalidated
 *   simplification: real wax and oil layers are partly opaque, order matters,
 *   and paper tooth fills up. Treat layered results as starting points.
 */

export type PressureLevel = "full" | "light";

/**
 * Where an application's color comes from:
 * "catalog" = the range's swatch, "measured" = measured on the maker's chart,
 * "estimated" = computed by the pressure model.
 */
export type ColorBasis = "catalog" | "measured" | "estimated";

export interface PencilApplication {
  pencil: Pencil;
  pressure: PressureLevel;
  basis: ColorBasis;
  hex: string;
  linear: LinearRgb;
  lab: Lab;
}

export interface ApplicationMatch {
  application: PencilApplication;
  deltaE: number;
}

export interface LayeredMatch {
  /** Two applications of different pencils. Ordered by pencil (number, id); order does not affect the result. */
  layers: readonly [PencilApplication, PencilApplication];
  hex: string;
  lab: Lab;
  deltaE: number;
}

const PAPER = 1;

function luminance({ r, g, b }: LinearRgb): number {
  return 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
}

/**
 * Estimates a light-pressure tint from a full-pressure color.
 *
 * Hybrid of two simple models, weighted by `model.weight`:
 * - density: each channel's reflectance raised to `strength` (thinner pigment);
 * - coverage: a mix of the full color and paper with the same luminance
 *   (pigment only on the tops of the paper tooth).
 * `strength` 1 returns the full color, 0 returns paper.
 * Must match predict() in tools/luminance-chart/calibrate_pressure_model.py.
 */
export function estimateLightTint(
  full: LinearRgb,
  strength: number = PRESSURE_MODEL.nominalLightStrength,
  model: Pick<PressureModel, "weight"> = PRESSURE_MODEL,
): LinearRgb {
  const clamp = (v: number) => Math.min(PAPER, Math.max(1e-6, v));
  const heavy = { r: clamp(full.r), g: clamp(full.g), b: clamp(full.b) };
  const density = {
    r: heavy.r ** strength,
    g: heavy.g ** strength,
    b: heavy.b ** strength,
  };
  const yHeavy = luminance(heavy);
  const coverage =
    PAPER - yHeavy < 1e-6 ? 0 : (PAPER - luminance(density)) / (PAPER - yHeavy);
  const mix = (c: number) => coverage * c + (1 - coverage) * PAPER;
  const w = model.weight;
  return {
    r: w * density.r + (1 - w) * mix(heavy.r),
    g: w * density.g + (1 - w) * mix(heavy.g),
    b: w * density.b + (1 - w) * mix(heavy.b),
  };
}

/** One layer over another on white paper: reflectances multiply. Commutative. */
export function layerColors(a: LinearRgb, b: LinearRgb): LinearRgb {
  return { r: a.r * b.r, g: a.g * b.g, b: a.b * b.b };
}

function fromLinear(
  pencil: Pencil,
  pressure: PressureLevel,
  basis: ColorBasis,
  linear: LinearRgb,
): PencilApplication {
  // Round-trip through 8-bit so the swatch shown and the color matched agree.
  const hex = rgbToHex(linearToRgb(linear));
  const quantised = rgbToLinear(hexToRgb(hex));
  return {
    pencil,
    pressure,
    basis,
    hex,
    linear: quantised,
    lab: linearToLab(quantised),
  };
}

/** Full and light applications of every pencil with a known color. */
export function pencilApplications(
  pencils: readonly Pencil[],
): PencilApplication[] {
  const out: PencilApplication[] = [];
  for (const pencil of pencils) {
    if (!pencil.rgb || !pencil.lab || !pencil.hex) continue;
    const full = rgbToLinear(pencil.rgb);
    out.push({
      pencil,
      pressure: "full",
      basis: "catalog",
      hex: pencil.hex,
      linear: full,
      lab: pencil.lab,
    });
    out.push(
      pencil.lightTint
        ? {
            pencil,
            pressure: "light",
            basis: "measured",
            hex: pencil.lightTint.hex,
            linear: rgbToLinear(pencil.lightTint.rgb),
            lab: pencil.lightTint.lab,
          }
        : fromLinear(pencil, "light", "estimated", estimateLightTint(full)),
    );
  }
  return out;
}

function comparePencils(a: Pencil, b: Pencil): number {
  return (
    a.productLine.localeCompare(b.productLine) ||
    a.number - b.number ||
    a.id.localeCompare(b.id)
  );
}

const PRESSURE_ORDER: Record<PressureLevel, number> = { full: 0, light: 1 };

/**
 * Ranks pencils by their closest application (full or light pressure).
 * Each pencil appears at most once. Deterministic: ties break by pencil, then
 * full before light.
 */
export function findClosestApplications(
  target: Lab,
  applications: readonly PencilApplication[],
  limit = 10,
): ApplicationMatch[] {
  const best = new Map<string, ApplicationMatch>();
  for (const application of applications) {
    const deltaE = deltaE2000(target, application.lab);
    const current = best.get(application.pencil.id);
    if (
      !current ||
      deltaE < current.deltaE ||
      (deltaE === current.deltaE &&
        PRESSURE_ORDER[application.pressure] <
          PRESSURE_ORDER[current.application.pressure])
    ) {
      best.set(application.pencil.id, { application, deltaE });
    }
  }
  return [...best.values()]
    .sort(
      (a, b) =>
        a.deltaE - b.deltaE ||
        comparePencils(a.application.pencil, b.application.pencil) ||
        PRESSURE_ORDER[a.application.pressure] -
          PRESSURE_ORDER[b.application.pressure],
    )
    .slice(0, Math.max(0, limit));
}

/** Every two-pencil layer of a set of applications, with the result precomputed. */
export interface LayerTable {
  first: Uint16Array;
  second: Uint16Array;
  /** Same value for every pressure combination of one pencil pair. */
  pair: Uint32Array;
  labs: Float64Array;
  applications: readonly PencilApplication[];
}

/** Each layer must shift the result by at least this ΔE00 from the other layer alone. */
export const MIN_LAYER_CONTRIBUTION = 2;

export function buildLayerTable(
  applications: readonly PencilApplication[],
): LayerTable {
  const sorted = [...applications].sort(
    (a, b) =>
      comparePencils(a.pencil, b.pencil) ||
      PRESSURE_ORDER[a.pressure] - PRESSURE_ORDER[b.pressure],
  );
  const pencilIndex = new Map<string, number>();
  for (const a of sorted)
    if (!pencilIndex.has(a.pencil.id))
      pencilIndex.set(a.pencil.id, pencilIndex.size);
  const first: number[] = [];
  const second: number[] = [];
  const pair: number[] = [];
  const labs: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const pi = pencilIndex.get(sorted[i]!.pencil.id)!;
      const pj = pencilIndex.get(sorted[j]!.pencil.id)!;
      if (pi === pj) continue;
      const lab = linearToLab(
        layerColors(sorted[i]!.linear, sorted[j]!.linear),
      );
      // Skip layers where one pencil barely changes the other (e.g. a white or
      // a very pale light tint): that is a single-pencil suggestion in disguise.
      if (
        deltaE2000(lab, sorted[i]!.lab) < MIN_LAYER_CONTRIBUTION ||
        deltaE2000(lab, sorted[j]!.lab) < MIN_LAYER_CONTRIBUTION
      )
        continue;
      first.push(i);
      second.push(j);
      pair.push(pi * pencilIndex.size + pj);
      labs.push(lab.l, lab.a, lab.b);
    }
  }
  return {
    first: Uint16Array.from(first),
    second: Uint16Array.from(second),
    pair: Uint32Array.from(pair),
    labs: Float64Array.from(labs),
    applications: sorted,
  };
}

/**
 * Ranks two-pencil layers by CIEDE2000 to `target`. Each pencil pair appears
 * once, with its best pressure combination. Deterministic: ties break by table
 * order (pencil, then full before light).
 */
export function findLayeredCombos(
  target: Lab,
  table: LayerTable,
  limit = 10,
): LayeredMatch[] {
  const { first, second, pair, labs } = table;
  const bestByPair = new Map<number, { index: number; deltaE: number }>();
  const lab: Lab = { l: 0, a: 0, b: 0 };
  for (let k = 0; k < first.length; k++) {
    lab.l = labs[3 * k]!;
    lab.a = labs[3 * k + 1]!;
    lab.b = labs[3 * k + 2]!;
    const deltaE = deltaE2000(target, lab);
    const current = bestByPair.get(pair[k]!);
    if (!current) bestByPair.set(pair[k]!, { index: k, deltaE });
    else if (deltaE < current.deltaE) {
      current.index = k;
      current.deltaE = deltaE;
    }
  }
  return [...bestByPair.values()]
    .sort((a, b) => a.deltaE - b.deltaE || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map(({ index, deltaE }) => {
      const { applications } = table;
      const a = applications[first[index]!]!;
      const b = applications[second[index]!]!;
      const linear = layerColors(a.linear, b.linear);
      return {
        layers: [a, b] as const,
        hex: rgbToHex(linearToRgb(linear)),
        lab: {
          l: labs[3 * index]!,
          a: labs[3 * index + 1]!,
          b: labs[3 * index + 2]!,
        },
        deltaE,
      };
    });
}

/** A layer must beat the best single application by at least this ΔE00 to be worth suggesting. */
export const LAYERING_MIN_GAIN = 0.5;

const applicationCache = new WeakMap<PencilCatalog, PencilApplication[]>();
const layerCache = new WeakMap<PencilCatalog, LayerTable>();

/** Applications for a catalog, computed once per catalog. */
export function applicationsFor(catalog: PencilCatalog): PencilApplication[] {
  let apps = applicationCache.get(catalog);
  if (!apps) {
    apps = pencilApplications(catalog.matchable);
    applicationCache.set(catalog, apps);
  }
  return apps;
}

/** Layer table for a catalog, computed on first use. */
export function layerTableFor(catalog: PencilCatalog): LayerTable {
  let table = layerCache.get(catalog);
  if (!table) {
    table = buildLayerTable(applicationsFor(catalog));
    layerCache.set(catalog, table);
  }
  return table;
}
