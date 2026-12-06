import {
  describeDeltaE,
  type PencilMatch,
} from "../../catalog/color-matching.ts";
import { formatLightfastness } from "../../catalog/lightfastness.ts";
import type { Pencil, PencilCatalog } from "../../catalog/pencil-catalog.ts";
import { rangeLabel } from "../../catalog/pencil-ranges.ts";
import type { PencilApplication } from "../../catalog/pressure.ts";
import { usePalettes } from "../../state/palette-store.ts";
import { Check, Plus } from "../icons.tsx";
import { PencilSwatch } from "./pencil-swatch.tsx";

/** A match, optionally at a specific pressure (otherwise the full-pressure swatch). */
export interface PressureAwareMatch extends PencilMatch {
  application?: PencilApplication;
}

interface PencilMatchListProps {
  catalog: PencilCatalog;
  matches: PressureAwareMatch[];
  /** Show which range each pencil belongs to (when matching across ranges). */
  showRange: boolean;
  onAdd: (match: PressureAwareMatch) => void;
}

export function PencilMatchList({
  catalog,
  matches,
  showRange,
  onAdd,
}: PencilMatchListProps) {
  const { palettes, activeId } = usePalettes();
  const active = palettes.find((p) => p.id === activeId);
  const inPalette = new Set(active?.entries.map((e) => e.pencilId));

  if (catalog.matchable.length === 0) {
    return (
      <div className="notice" role="note">
        <p className="notice-title">No pencil colors to match against yet</p>
        <p>
          The catalog lists {catalog.pencils.length} pencils, but none has a
          known swatch color
          {catalog.placeholderHexes.length > 0 && (
            <>
              {" "}
              (every entry uses the placeholder{" "}
              <code>{catalog.placeholderHexes.join(", ")}</code>)
            </>
          )}
          . Add sourced HEX values to the catalog data and matches will appear
          here automatically.
        </p>
      </div>
    );
  }

  return (
    <ol className="match-list" aria-label="Closest pencils">
      {matches.map((match, index) => {
        const { pencil, deltaE, application } = match;
        const hex = application?.hex ?? pencil.hex;
        const added = inPalette.has(pencil.id);
        const label = `${pencilTitle(pencil, showRange)}`;
        return (
          <li key={pencil.id} className="match-row">
            <span className="match-rank" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <PencilSwatch hex={hex} />
            <span className="match-name">
              <span>
                <span className="pencil-number">{pencil.code}</span>{" "}
                {pencil.displayName}
              </span>
              <span className="match-meta">
                {showRange && (
                  <span className="range-tag">{rangeLabel(pencil)}</span>
                )}
                {application?.pressure === "light" && (
                  <PressureTag application={application} />
                )}
                <span className="match-hex">{hex}</span>
                <LightfastnessBadge pencil={pencil} />
              </span>
            </span>
            <span
              className="match-delta"
              title={`CIEDE2000 ΔE ${deltaE.toFixed(2)}: ${describeDeltaE(deltaE)}`}
            >
              <span className="delta-value">ΔE {deltaE.toFixed(1)}</span>
              <span className="delta-label">{describeDeltaE(deltaE)}</span>
            </span>
            <button
              type="button"
              className="icon-button"
              onClick={() => onAdd(match)}
              disabled={added}
              aria-label={
                added ? `${label} is in the palette` : `Add ${label} to palette`
              }
              title={added ? "In palette" : "Add to palette"}
            >
              {added ? <Check /> : <Plus />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

const BASIS_TITLE: Record<PencilApplication["basis"], string> = {
  catalog: "Full-pressure swatch from the catalog",
  measured: "Light-pressure tint measured from the maker's chart",
  estimated:
    "Light-pressure tint estimated from the full-pressure swatch by rangeen's pressure model",
};

/** "light · est." chip for a pencil application; nothing for a plain full-pressure swatch. */
export function PressureTag({
  application,
}: {
  application: PencilApplication;
}) {
  if (application.pressure === "full") {
    return (
      <span className="pressure-tag" title={BASIS_TITLE.catalog}>
        full
      </span>
    );
  }
  const estimated = application.basis === "estimated";
  return (
    <span
      className={`pressure-tag pressure-tag--light${estimated ? " pressure-tag--estimated" : ""}`}
      title={BASIS_TITLE[application.basis]}
    >
      light · {estimated ? "est." : "measured"}
    </span>
  );
}

export function LightfastnessBadge({ pencil }: { pencil: Pencil }) {
  const lf = formatLightfastness(pencil);
  if (!lf) return null;
  return (
    <span
      className={`lightfastness lightfastness--${pencil.lightfastnessScale ?? "unknown"}`}
      title={lf.description}
    >
      <span className="visually-hidden">{lf.description}</span>
      <span aria-hidden="true">
        {lf.label}
        {lf.emptyStars && (
          <span className="lightfastness-empty">{lf.emptyStars}</span>
        )}
      </span>
    </span>
  );
}

/** "Luminance 001 White" or "101 White". */
export function pencilTitle(pencil: Pencil, withRange: boolean): string {
  return `${withRange ? `${rangeLabel(pencil)} ` : ""}${pencil.code} ${pencil.displayName}`;
}
