import { describeDeltaE } from "../../catalog/color-matching.ts";
import { rangeLabel } from "../../catalog/pencil-ranges.ts";
import type { LayeredMatch } from "../../catalog/pressure.ts";
import { usePalettes } from "../../state/palette-store.ts";
import { Check, Plus } from "../icons.tsx";
import { pencilTitle, PressureTag } from "./pencil-match-list.tsx";
import { PencilSwatch } from "./pencil-swatch.tsx";

interface LayeredMatchListProps {
  combos: LayeredMatch[];
  showRange: boolean;
  onAdd: (combo: LayeredMatch) => void;
}

/** Two-pencil layer suggestions: each row shows both layers and the estimated result. */
export function LayeredMatchList({
  combos,
  showRange,
  onAdd,
}: LayeredMatchListProps) {
  const { palettes, activeId } = usePalettes();
  const active = palettes.find((p) => p.id === activeId);
  const inPalette = new Set(active?.entries.map((e) => e.pencilId));

  return (
    <ol className="match-list" aria-label="Two-pencil layers">
      {combos.map((combo, index) => {
        const [a, b] = combo.layers;
        const added = inPalette.has(a.pencil.id) && inPalette.has(b.pencil.id);
        const label = `${pencilTitle(a.pencil, showRange)} and ${pencilTitle(b.pencil, showRange)}`;
        return (
          <li
            key={`${a.pencil.id}|${b.pencil.id}`}
            className="match-row layer-row"
          >
            <span className="match-rank" aria-hidden="true">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="layer-swatches" aria-hidden="true">
              <PencilSwatch hex={a.hex} size="sm" />
              <PencilSwatch hex={b.hex} size="sm" />
              <PencilSwatch hex={combo.hex} />
            </span>
            <span className="match-name layer-names">
              {[a, b].map((layer) => (
                <span key={layer.pencil.id} className="layer-line">
                  <span>
                    <span className="pencil-number">{layer.pencil.code}</span>{" "}
                    {layer.pencil.displayName}
                  </span>
                  <span className="match-meta">
                    {showRange && (
                      <span className="range-tag">
                        {rangeLabel(layer.pencil)}
                      </span>
                    )}
                    <PressureTag application={layer} />
                  </span>
                </span>
              ))}
            </span>
            <span
              className="match-delta"
              title={`Estimated result ${combo.hex}. CIEDE2000 ΔE ${combo.deltaE.toFixed(2)}: ${describeDeltaE(combo.deltaE)}`}
            >
              <span className="delta-value">ΔE {combo.deltaE.toFixed(1)}</span>
              <span className="delta-label">estimate</span>
            </span>
            <button
              type="button"
              className="icon-button"
              onClick={() => onAdd(combo)}
              disabled={added}
              aria-label={
                added
                  ? `${label} are in the palette`
                  : `Add ${label} to palette`
              }
              title={added ? "Both in palette" : "Add both to palette"}
            >
              {added ? <Check /> : <Plus />}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
