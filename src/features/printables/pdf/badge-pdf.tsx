import { Image, Text, View } from "@react-pdf/renderer";
import type { BadgeLayout } from "@/features/printables/badge-layout";
import type { Rect } from "@/features/printables/badge-outline";
import { badgeFontFamiliesPdf } from "@/features/printables/badge-font-css";

function absolute(rect: Rect) {
  return {
    position: "absolute",
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
  } as const;
}

export function BadgePdf({ layout, rect }: { layout: BadgeLayout; rect: Rect }) {
  return (
    <View
      style={{
        ...absolute(rect),
        overflow: "hidden",
        borderRadius: layout.cornerRadiusPt,
      }}
    >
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
