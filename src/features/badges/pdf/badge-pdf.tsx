import { Image, Text, View } from "@react-pdf/renderer";
import type { BadgeLayout, Rect } from "@/features/badges/badge-layout";
import { badgeFontFamiliesPdf } from "@/features/badges/badge-font-css";

function absolute(rect: Rect) {
  return {
    position: "absolute",
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
  } as const;
}

/**
 * Render one laid-out badge into the given PDF rectangle; rects are in points.
 */
export function BadgePdf({ layout, rect }: { layout: BadgeLayout; rect: Rect }) {
  return (
    <View style={{ ...absolute(rect), overflow: "hidden" }}>
      {layout.accent ? (
        <View style={{ ...absolute(layout.accent.rect), backgroundColor: layout.accent.color }} />
      ) : null}

      {layout.orgLogo ? (
        <Image src={layout.orgLogo.src} style={absolute(layout.orgLogo.rect)} />
      ) : null}

      {layout.sponsorLogos.map((logo) => (
        <Image key={logo.key} src={logo.src} style={absolute(logo.rect)} />
      ))}

      {layout.texts.map((text) => (
        <Text
          key={text.key}
          style={{
            position: "absolute",
            left: 0,
            top: text.lineTopY,
            width: layout.widthPt,
            textAlign: "center",
            fontFamily: badgeFontFamiliesPdf(text.fontFamily),
            fontWeight: text.fontWeight,
            fontSize: text.fontSizePt,
            color: text.color,
          }}
        >
          {text.text}
        </Text>
      ))}
    </View>
  );
}
