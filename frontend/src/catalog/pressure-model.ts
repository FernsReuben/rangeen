import rawModel from "./data/pressure-model.json" with { type: "json" };

export interface ErrorStats {
  median: number;
  p75: number;
  p90: number;
  max: number;
  n: number;
}

export interface PressureModel {
  /** Share of the pigment-density prediction in the hybrid; the rest is paper coverage. */
  weight: number;
  /** Typical light-pressure strength (light density ÷ full density) on the calibration chart. */
  nominalLightStrength: number;
  /** ΔE00 of estimated vs measured Luminance tints at the nominal strength. */
  errorAtNominal: ErrorStats;
  calibratedOn: string;
  pencils: number;
}

function isStats(v: unknown): v is ErrorStats {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return ["median", "p75", "p90", "max", "n"].every(
    (k) => typeof s[k] === "number" && Number.isFinite(s[k]),
  );
}

export function parsePressureModel(raw: unknown): PressureModel {
  const fail = (why: string): never => {
    throw new Error(`pressure-model.json: ${why}`);
  };
  if (typeof raw !== "object" || raw === null) return fail("not an object");
  const r = raw as Record<string, unknown>;
  if (r.model !== "hybrid-density-coverage")
    fail(`unknown model ${String(r.model)}`);
  const weight = r.weight;
  const strength = r.nominalLightStrength;
  if (typeof weight !== "number" || weight < 0 || weight > 1)
    return fail("weight must be 0–1");
  if (typeof strength !== "number" || strength <= 0 || strength >= 1)
    return fail("nominalLightStrength must be between 0 and 1");
  const validation = r.validation as Record<string, unknown> | undefined;
  const provenance = r.provenance as Record<string, unknown> | undefined;
  if (!validation || !isStats(validation.atNominalStrength))
    return fail("missing validation.atNominalStrength");
  if (
    !provenance ||
    typeof provenance.calibratedOn !== "string" ||
    typeof provenance.pencils !== "number"
  )
    return fail("missing provenance");
  return {
    weight,
    nominalLightStrength: strength,
    errorAtNominal: validation.atNominalStrength,
    calibratedOn: provenance.calibratedOn,
    pencils: provenance.pencils,
  };
}

/** Calibrated by tools/luminance-chart/calibrate_pressure_model.py. See data/PRESSURE-MODEL.md. */
export const PRESSURE_MODEL: PressureModel = parsePressureModel(rawModel);
