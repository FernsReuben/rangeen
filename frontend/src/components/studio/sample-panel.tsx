import { useMemo, useState } from "react";
import {
  SAMPLE_SIZES,
  type ColorSample,
  type SampleSize,
} from "../../analysis/pixel-sampling.ts";
import { findClosestPencils } from "../../catalog/color-matching.ts";
import type { PencilCatalog } from "../../catalog/pencil-catalog.ts";
import {
  COLOR_SOURCE_NOTES,
  type RangeSelection,
} from "../../catalog/pencil-ranges.ts";
import {
  applicationsFor,
  findClosestApplications,
  findLayeredCombos,
  LAYERING_MIN_GAIN,
  layerTableFor,
  type LayeredMatch,
} from "../../catalog/pressure.ts";
import { PRESSURE_MODEL } from "../../catalog/pressure-model.ts";
import { labToLch } from "../../color/color-conversion.ts";
import { useHoverSample } from "../../state/hover-sample-store.ts";
import { Copy, Check, Unlock } from "../icons.tsx";
import { LayeredMatchList } from "./layered-match-list.tsx";
import {
  PencilMatchList,
  PressureTag,
  pencilTitle,
  type PressureAwareMatch,
} from "./pencil-match-list.tsx";
import { PencilSwatch } from "./pencil-swatch.tsx";
import { RangeSelector } from "./range-selector.tsx";

interface SamplePanelProps {
  catalog: PencilCatalog;
  range: RangeSelection;
  onRangeChange: (range: RangeSelection) => void;
  hasImage: boolean;
  lockedSample: ColorSample | null;
  sampleSize: SampleSize;
  onSampleSizeChange: (size: SampleSize) => void;
  onUnlock: () => void;
  onAddMatch: (match: PressureAwareMatch, sourceHex: string) => void;
  onAddLayers: (combo: LayeredMatch, sourceHex: string) => void;
}

type MatchMode = "full" | "any" | "layered";

const MATCH_MODES: Array<{ value: MatchMode; label: string }> = [
  { value: "full", label: "Full pressure" },
  { value: "any", label: "Any pressure" },
  { value: "layered", label: "Two layers" },
];

const fmt = (n: number) =>
  Object.is(Math.round(n * 10) / 10, -0)
    ? "0.0"
    : (Math.round(n * 10) / 10).toFixed(1);

export function SamplePanel({
  catalog,
  range,
  onRangeChange,
  hasImage,
  lockedSample,
  sampleSize,
  onSampleSizeChange,
  onUnlock,
  onAddMatch,
  onAddLayers,
}: SamplePanelProps) {
  const hover = useHoverSample();
  const sample = lockedSample ?? hover;
  const [mode, setMode] = useState<MatchMode>("full");
  const matches = useMemo((): PressureAwareMatch[] => {
    if (!sample) return [];
    if (mode !== "any")
      return findClosestPencils(sample.lab, catalog.matchable);
    return findClosestApplications(sample.lab, applicationsFor(catalog)).map(
      ({ application, deltaE }) => ({
        pencil: application.pencil,
        deltaE,
        application,
      }),
    );
  }, [sample, catalog, mode]);
  // Layering searches every pencil pair (~90k for both ranges), so it runs only
  // for a locked color, never on pointer movement.
  const layered = useMemo(() => {
    if (mode !== "layered" || !lockedSample || catalog.matchable.length < 2)
      return null;
    const best = findClosestApplications(
      lockedSample.lab,
      applicationsFor(catalog),
      1,
    )[0];
    const combos = findLayeredCombos(lockedSample.lab, layerTableFor(catalog));
    return { best, combos };
  }, [mode, lockedSample, catalog]);

  return (
    <div className="sample-panel">
      <fieldset className="segmented">
        <legend>Sample size</legend>
        {SAMPLE_SIZES.map((size) => (
          <label key={size} className="segment">
            <input
              type="radio"
              name="sample-size"
              value={size}
              checked={sampleSize === size}
              onChange={() => onSampleSizeChange(size)}
            />
            <span>{size === 1 ? "1 px" : `${size}×${size}`}</span>
          </label>
        ))}
      </fieldset>

      {sample ? (
        <SampleReadout
          sample={sample}
          locked={lockedSample !== null}
          onUnlock={onUnlock}
        />
      ) : (
        <p className="empty-hint">
          {hasImage
            ? "Hover over the image to preview colors. Click to lock one."
            : "Add a reference image to start sampling colors."}
        </p>
      )}

      {lockedSample && hover && hover.hex !== lockedSample.hex && (
        <p className="hover-peek" aria-live="off">
          <PencilSwatch hex={hover.hex} size="sm" /> under cursor{" "}
          <code>{hover.hex}</code>
        </p>
      )}

      {sample && (
        <section aria-label="Closest pencils" className="matches">
          <h3 className="panel-heading">
            {mode === "layered" ? "Two-pencil layers" : "Closest pencils"}{" "}
            <span className="muted">· CIEDE2000</span>
          </h3>
          <RangeSelector value={range} onChange={onRangeChange} />
          <MatchModeSelector value={mode} onChange={setMode} />
          {mode !== "layered" ? (
            <PencilMatchList
              catalog={catalog}
              matches={matches}
              showRange={range === "all"}
              onAdd={(m) => onAddMatch(m, sample.hex)}
            />
          ) : !lockedSample ? (
            <p className="empty-hint">
              Click the image to lock a color. Layer suggestions are worked out
              for locked colors only.
            </p>
          ) : layered && layered.combos.length > 0 ? (
            <>
              {layered.best &&
                layered.combos[0]!.deltaE >
                  layered.best.deltaE - LAYERING_MIN_GAIN && (
                  <div className="notice notice--quiet" role="note">
                    <p>
                      Layering doesn't beat a single pencil here:{" "}
                      <strong>
                        {pencilTitle(
                          layered.best.application.pencil,
                          range === "all",
                        )}
                      </strong>{" "}
                      <PressureTag application={layered.best.application} /> is
                      already ΔE {layered.best.deltaE.toFixed(1)} away.
                    </p>
                  </div>
                )}
              <LayeredMatchList
                combos={layered.combos}
                showRange={range === "all"}
                onAdd={(combo) => onAddLayers(combo, sample.hex)}
              />
            </>
          ) : (
            <p className="empty-hint">
              Not enough pencils with known colors to suggest layers.
            </p>
          )}
          <p className="fine-print">
            {sourceNotes(matches.map((m) => m.pencil.colorSource))}{" "}
            {mode !== "full" && <PressureNote />}{" "}
            {mode === "layered" && (
              <>
                Layers are estimated by multiplying the two colors, as if each
                were a transparent glaze on white paper. This hasn't been
                checked against real layered swatches, and layer order, wax
                build-up and burnishing aren't modelled: treat these as starting
                points and test them on your paper.{" "}
              </>
            )}
            Swatches are approximations: paper, pressure, layering and lighting
            all change how a pencil looks on the page. Metallic pencils are
            never suggested.
          </p>
        </section>
      )}
    </div>
  );
}

function MatchModeSelector({
  value,
  onChange,
}: {
  value: MatchMode;
  onChange: (mode: MatchMode) => void;
}) {
  return (
    <fieldset className="segmented segmented--range">
      <legend>Pressure and layering</legend>
      {MATCH_MODES.map((option) => (
        <label key={option.value} className="segment">
          <input
            type="radio"
            name="match-mode"
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function PressureNote() {
  const { errorAtNominal: e } = PRESSURE_MODEL;
  return (
    <>
      Light-pressure tints for Luminance are measured from the faded end of the
      chart's strokes. Polychromos tints are estimated from the full-pressure
      swatch; checked against Luminance, estimates are typically ΔE{" "}
      {e.median.toFixed(0)} off and 1 in 10 is more than ΔE {e.p90.toFixed(0)}{" "}
      off.
    </>
  );
}

function sourceNotes(sources: Array<string | null>): string {
  return [...new Set(sources)]
    .map((key) => (key ? COLOR_SOURCE_NOTES[key] : undefined))
    .filter((note): note is string => Boolean(note))
    .join(" ");
}

function SampleReadout({
  sample,
  locked,
  onUnlock,
}: {
  sample: ColorSample;
  locked: boolean;
  onUnlock: () => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const lch = labToLch(sample.lab);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      window.setTimeout(() => setCopied((c) => (c === text ? null : c)), 1200);
    } catch (error) {
      console.error("[sample] Clipboard write failed:", error);
    }
  };

  const rows: Array<[string, string]> = [
    ["HEX", sample.hex],
    ["RGB", `${sample.rgb.r}, ${sample.rgb.g}, ${sample.rgb.b}`],
    ["LAB", `${fmt(sample.lab.l)}, ${fmt(sample.lab.a)}, ${fmt(sample.lab.b)}`],
    ["LCh", `${fmt(lch.l)}, ${fmt(lch.c)}, ${Math.round(lch.h)}°`],
  ];

  return (
    <div className={`readout${locked ? " readout--locked" : ""}`}>
      <div className="readout-swatch" style={{ background: sample.hex }}>
        <span className="readout-state">{locked ? "Locked" : "Hover"}</span>
      </div>
      <dl className="readout-values">
        {rows.map(([label, value]) => (
          <div key={label} className="readout-row">
            <dt>{label}</dt>
            <dd>
              <code>{value}</code>
              <button
                type="button"
                className="icon-button icon-button--quiet"
                onClick={() => copy(value)}
                aria-label={`Copy ${label} ${value}`}
                title="Copy"
              >
                {copied === value ? <Check /> : <Copy />}
              </button>
            </dd>
          </div>
        ))}
      </dl>
      <p className="readout-meta">
        {sample.x !== null && sample.y !== null ? (
          <>
            Pixel {sample.x}, {sample.y} ·{" "}
            {sample.size === 1
              ? "single pixel"
              : `${sample.size}×${sample.size} average`}
          </>
        ) : (
          "Color from image analysis"
        )}
        <span className="muted"> · LAB D65</span>
      </p>
      {locked && (
        <button
          type="button"
          className="button button--ghost"
          onClick={onUnlock}
        >
          <Unlock /> Unlock <kbd>Esc</kbd>
        </button>
      )}
    </div>
  );
}
