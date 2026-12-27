import { Image, View } from "@react-pdf/renderer";
import { PdfText } from "@/features/badges/pdf/pdf-text";
import type { BadgeLayout, Rect } from "@/features/badges/badge-layout";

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
        <PdfText
          key={text.key}
          runs={text.fontRuns}
          style={{
            position: "absolute",
            left: 0,
            top: text.lineTopY,
            width: layout.widthPt,
            textAlign: "center",
            fontWeight: text.fontWeight,
            fontSize: text.fontSizePt,
            color: text.color,
          }}
        />
      ))}
    </View>
  );
}
