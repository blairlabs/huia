import type { CSSProperties } from "react";
import type { BadgeCountryFlagItem, BadgeLineRegion } from "@/features/printables/badge-layout";
import { badgeFontStack } from "@/features/printables/badge-font-css";
import { flagUrl } from "@/shared/country";

function CountryFlagHtml({ item }: { item: BadgeCountryFlagItem }) {
  const size: CSSProperties = {
    width: item.widthPt,
    height: item.heightPt,
    alignSelf: item.alignSelf,
    flexShrink: 0,
  };

  if (item.code) return <img src={flagUrl(item.code)} alt="" draggable={false} style={size} />;

  return (
    <div
      style={{
        ...size,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        border: "1px dashed #a1a1aa",
        borderRadius: 2,
        backgroundColor: "#f4f4f5",
        color: "#71717a",
        fontSize: Math.max(6, Math.min(item.heightPt / 4, 14)),
      }}
    >
      Flag
    </div>
  );
}

export function LineRegionHtml({ region }: { region: BadgeLineRegion }) {
  if (region.items.length === 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        left: region.x,
        top: region.y,
        width: region.width,
        height: region.height,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: region.gapPt,
        alignItems: region.align,
      }}
    >
      {region.items.map((item) =>
        item.kind === "countryFlag" ? (
          <CountryFlagHtml key={item.key} item={item} />
        ) : (
          <div
            key={item.key}
            style={{
              maxWidth: region.width,
              alignSelf: item.alignSelf,
              fontFamily: badgeFontStack(item.fontFamily),
              fontSize: item.fontSize,
              fontWeight: item.fontWeight,
              color: item.color,
              lineHeight: 1.1,
              hyphens: "none",
              overflowWrap: "normal",
              wordBreak: "keep-all",
              textAlign: item.textAlign,
              whiteSpace: "pre-wrap",
            }}
          >
            {item.value}
          </div>
        ),
      )}
    </div>
  );
}
