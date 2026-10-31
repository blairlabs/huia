import { Image, Text, View } from "@react-pdf/renderer";
import type { BadgeLineRegion } from "@/features/printables/badge-layout";
import { badgeFontFamiliesPdf } from "@/features/printables/badge-font-css";
import { flagUrl } from "@/shared/country";

export function LineRegionPdf({
  region,
  assetOrigin = "",
}: {
  region: BadgeLineRegion;
  assetOrigin?: string;
}) {
  if (region.items.length === 0) return null;

  return (
    <View
      key={region.items.map((item) => item.key).join(",")}
      style={{
        position: "absolute",
        left: region.x,
        top: region.y,
        width: region.width,
        height: region.height,
        justifyContent: "center",
        gap: region.gapPt,
        alignItems: region.align,
      }}
    >
      {region.items.map((item) => {
        if (item.kind === "countryFlag") {
          return item.code ? (
            <Image
              key={item.key}
              src={`${assetOrigin}${flagUrl(item.code)}`}
              style={{ alignSelf: item.alignSelf, width: item.widthPt, height: item.heightPt }}
            />
          ) : null;
        }

        return (
          <Text
            key={item.key}
            style={{
              maxWidth: region.width,
              alignSelf: item.alignSelf,
              fontFamily: badgeFontFamiliesPdf(item.fontFamily),
              fontSize: item.fontSize,
              fontWeight: item.fontWeight,
              color: item.color,
              textAlign: item.textAlign,
            }}
          >
            {item.value}
          </Text>
        );
      })}
    </View>
  );
}
