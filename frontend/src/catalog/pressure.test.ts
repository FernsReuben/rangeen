import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { deltaE2000 } from "../color/ciede2000.ts";
import {
  hexToLab,
  hexToRgb,
  linearToLab,
  rgbToLinear,
  type LinearRgb,
} from "../color/color-conversion.ts";
import { LUMINANCE_CATALOG } from "./luminance.ts";
import { buildCatalog } from "./pencil-catalog.ts";
import { ALL_PENCILS } from "./pencil-ranges.ts";
import { POLYCHROMOS_CATALOG } from "./polychromos.ts";
import {
  applicationsFor,
  buildLayerTable,
  estimateLightTint,
  findClosestApplications,
  findLayeredCombos,
  layerColors,
  MIN_LAYER_CONTRIBUTION,
  pencilApplications,
} from "./pressure.ts";
import { parsePressureModel, PRESSURE_MODEL } from "./pressure-model.ts";

const lin = (hex: string): LinearRgb => rgbToLinear(hexToRgb(hex));
const close = (a: LinearRgb, b: LinearRgb, eps = 1e-6) =>
  Math.abs(a.r - b.r) < eps &&
  Math.abs(a.g - b.g) < eps &&
  Math.abs(a.b - b.b) < eps;
const WHITE = { r: 1, g: 1, b: 1 };

describe("estimateLightTint", () => {
  const red = lin("#B03A2E");

  it("returns the full color at strength 1 and paper at strength 0", () => {
    assert.ok(close(estimateLightTint(red, 1), red));
    assert.ok(close(estimateLightTint(red, 0), WHITE));
  });

  it("gets lighter monotonically as strength falls", () => {
    let previous = -1;
    for (const f of [1, 0.8, 0.6, 0.4, 0.2, 0]) {
      const l = linearToLab(estimateLightTint(red, f)).l;
      assert.ok(l > previous, `L* ${l} at strength ${f}`);
      previous = l;
    }
  });

  it("leaves white unchanged and stays within gamut for black", () => {
    assert.ok(close(estimateLightTint(WHITE, 0.5), WHITE));
    const black = estimateLightTint({ r: 0, g: 0, b: 0 }, 0.5);
    for (const c of [black.r, black.g, black.b]) assert.ok(c > 0 && c < 1);
  });
});

describe("layerColors", () => {
  const a = lin("#C9A227");
  const b = lin("#2E6DB0");

  it("is commutative, has white as identity and darkens", () => {
    assert.ok(close(layerColors(a, b), layerColors(b, a)));
    assert.ok(close(layerColors(a, WHITE), a));
    const l = linearToLab(layerColors(a, b)).l;
    assert.ok(l < linearToLab(a).l && l < linearToLab(b).l);
  });
});

describe("pressure model data", () => {
  it("loads the calibrated model", () => {
    assert.equal(PRESSURE_MODEL.weight, 0.5);
    assert.ok(
      PRESSURE_MODEL.nominalLightStrength > 0.4 &&
        PRESSURE_MODEL.nominalLightStrength < 0.7,
    );
    assert.ok(PRESSURE_MODEL.errorAtNominal.n >= 90);
  });

  it("rejects malformed model files", () => {
    assert.throws(() => parsePressureModel({ model: "other" }));
    assert.throws(() =>
      parsePressureModel({ model: "hybrid-density-coverage", weight: 2 }),
    );
  });

  it("reproduces the calibration's error on the Luminance chart", () => {
    // Same computation as calibrate_pressure_model.py, in TypeScript.
    const errors = LUMINANCE_CATALOG.pencils
      .filter((p) => p.lightTint?.strength != null)
      .map((p) =>
        deltaE2000(
          linearToLab(estimateLightTint(lin(p.hex!))),
          p.lightTint!.lab,
        ),
      )
      .sort((x, y) => x - y);
    const median =
      (errors[(errors.length - 1) >> 1]! + errors[errors.length >> 1]!) / 2;
    assert.ok(
      Math.abs(median - PRESSURE_MODEL.errorAtNominal.median) < 0.05,
      `median ${median}`,
    );
  });
});

describe("light-pressure tints in the catalogs", () => {
  it("has a measured tint for every Luminance pencil, lighter than full pressure", () => {
    const tints = LUMINANCE_CATALOG.pencils.filter((p) => p.lightTint);
    assert.equal(tints.length, 100);
    for (const p of tints) {
      if (p.lightTint!.strength === null) continue; // no measurable fade (pale pencils)
      assert.ok(
        p.lightTint!.lab.l >= p.lab!.l,
        `${p.code} light tint darker than full`,
      );
    }
    const pale = tints
      .filter((p) => p.lightTint!.strength === null)
      .map((p) => p.code);
    assert.deepEqual(pale, ["242", "801"]);
  });

  it("never measures Polychromos tints, so all 117 are estimated", () => {
    assert.ok(POLYCHROMOS_CATALOG.pencils.every((p) => p.lightTint === null));
    const light = applicationsFor(POLYCHROMOS_CATALOG).filter(
      (a) => a.pressure === "light",
    );
    assert.equal(light.length, 117);
    assert.ok(
      light.every((a) => a.basis === "estimated" && !a.pencil.metallic),
    );
  });

  it("uses measured tints for Luminance and catalog swatches at full pressure", () => {
    const apps = applicationsFor(LUMINANCE_CATALOG);
    assert.equal(apps.length, 200);
    assert.ok(
      apps.every(
        (a) => a.basis === (a.pressure === "full" ? "catalog" : "measured"),
      ),
    );
  });

  it("rejects malformed light tints", () => {
    const rec = {
      id: "x",
      brand: "B",
      product_line: "P",
      art_number: 1,
      name: "N",
      hex: "#112233",
    };
    const bad = buildCatalog(
      [{ ...rec, light_tint: { hex: "nope", strength: 0.5 } }],
      "t",
    );
    assert.equal(bad.rejected.length, 1);
    const badStrength = buildCatalog(
      [{ ...rec, light_tint: { hex: "#445566", strength: 2 } }],
      "t",
    );
    assert.equal(badStrength.rejected.length, 1);
  });
});

// Test fixture only: invented colors, not catalog data.
const fixture = buildCatalog(
  [
    ["#C0392B", 1],
    ["#2471A3", 2],
    ["#F4D03F", 3],
    ["#7D3C98", 4],
    ["#FFFFFF", 5],
  ].map(([hex, n]) => ({
    id: `id-${n}`,
    brand: "Test",
    product_line: "Test",
    art_number: n,
    name: `Test ${n}`,
    hex,
  })),
  "fixture",
);

describe("findClosestApplications", () => {
  it("lists each pencil once, using its closer pressure", () => {
    const apps = pencilApplications(fixture.matchable);
    const lightRed = apps.find(
      (a) => a.pencil.number === 1 && a.pressure === "light",
    )!;
    const matches = findClosestApplications(lightRed.lab, apps, 10);
    assert.equal(matches.length, 5);
    assert.equal(new Set(matches.map((m) => m.application.pencil.id)).size, 5);
    assert.equal(matches[0]!.application, lightRed);
    assert.equal(matches[0]!.deltaE, 0);
  });

  it("is deterministic regardless of input order", () => {
    const apps = pencilApplications(fixture.matchable);
    const target = hexToLab("#9A6B5C");
    const a = findClosestApplications(target, apps, 5);
    const b = findClosestApplications(target, [...apps].reverse(), 5);
    assert.deepEqual(
      a.map((m) => [m.application.pencil.id, m.application.pressure]),
      b.map((m) => [m.application.pencil.id, m.application.pressure]),
    );
  });
});

describe("findLayeredCombos", () => {
  const apps = pencilApplications(fixture.matchable);
  const table = buildLayerTable(apps);

  it("never pairs a pencil with itself and lists each pair once", () => {
    const combos = findLayeredCombos(hexToLab("#4A7A40"), table, 100);
    const pairs = combos.map(
      (c) => `${c.layers[0].pencil.id}|${c.layers[1].pencil.id}`,
    );
    assert.equal(new Set(pairs).size, pairs.length);
    assert.ok(
      combos.every((c) => c.layers[0].pencil.id !== c.layers[1].pencil.id),
    );
  });

  it("drops layers where one pencil barely changes the other", () => {
    const combos = findLayeredCombos(hexToLab("#C0392B"), table, 100);
    assert.ok(
      combos.every((c) => c.layers.every((l) => l.pencil.number !== 5)),
    );
    for (const c of combos)
      for (const l of c.layers)
        assert.ok(deltaE2000(c.lab, l.lab) >= MIN_LAYER_CONTRIBUTION);
  });

  it("finds yellow over blue for green, and is order-independent", () => {
    const target = linearToLab(layerColors(lin("#F4D03F"), lin("#2471A3")));
    const [best] = findLayeredCombos(target, table, 1);
    assert.deepEqual(
      best!.layers.map((l) => [l.pencil.number, l.pressure]),
      [
        [2, "full"],
        [3, "full"],
      ],
    );
    assert.ok(best!.deltaE < 0.5);
    const reversed = findLayeredCombos(
      target,
      buildLayerTable([...apps].reverse()),
      1,
    );
    assert.equal(reversed[0]!.deltaE, best!.deltaE);
    assert.deepEqual(reversed[0]!.layers, best!.layers);
  });

  it("runs on the combined catalogs", () => {
    const combos = findLayeredCombos(hexToLab("#7A5C48"), layerTableAll(), 10);
    assert.equal(combos.length, 10);
    for (let i = 1; i < combos.length; i++)
      assert.ok(combos[i]!.deltaE >= combos[i - 1]!.deltaE);
  });
});

function layerTableAll() {
  return buildLayerTable(applicationsFor(ALL_PENCILS));
}
