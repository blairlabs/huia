import type { PaperSize, SheetOrientation } from "./badge-geometry";

export const PRINTABLE_KINDS = ["badge", "placard", "tentA4", "tentA5"] as const;

export type PrintableKind = (typeof PRINTABLE_KINDS)[number];

export type PresetPrintableKind = Exclude<PrintableKind, "badge">;

export type PrintableKindPreset = {
  paperSize: PaperSize;
  sheetOrientation: SheetOrientation;
  faceWidthMm: number;
  faceHeightMm: number;
  folded: boolean;
};

export const PRINTABLE_KIND_PRESETS: Record<PresetPrintableKind, PrintableKindPreset> = {
  placard: {
    paperSize: "a4",
    sheetOrientation: "landscape",
    faceWidthMm: 297,
    faceHeightMm: 210,
    folded: false,
  },
  tentA4: {
    paperSize: "a3",
    sheetOrientation: "portrait",
    faceWidthMm: 297,
    faceHeightMm: 210,
    folded: true,
  },
  tentA5: {
    paperSize: "a4",
    sheetOrientation: "portrait",
    faceWidthMm: 210,
    faceHeightMm: 148.5,
    folded: true,
  },
};

export const PRINTABLE_KIND_LABELS: Record<PrintableKind, string> = {
  badge: "Badges",
  placard: "Placards",
  tentA4: "A4 table tents",
  tentA5: "A5 table tents",
};

export function isPrintableKind(value: string): value is PrintableKind {
  return PRINTABLE_KINDS.some((kind) => kind === value);
}

export function printableKindPreset(kind: PrintableKind): PrintableKindPreset | null {
  return kind === "badge" ? null : PRINTABLE_KIND_PRESETS[kind];
}

type PresetConfig = {
  kind: PrintableKind;
  paperSize: PaperSize;
  sheetOrientation: SheetOrientation;
  sheetMarginMm: number;
  sheetBadgeGapXMm: number;
  sheetBadgeGapYMm: number;
  badge: { widthMm: number; heightMm: number; cornerRadiusMm: number; contentPaddingMm: number };
};

export function applyPrintableKindPreset<TConfig extends PresetConfig>(config: TConfig): TConfig {
  const preset = printableKindPreset(config.kind);

  if (!preset) return config;

  return {
    ...config,
    paperSize: preset.paperSize,
    sheetOrientation: preset.sheetOrientation,
    sheetMarginMm: 0,
    sheetBadgeGapXMm: 0,
    sheetBadgeGapYMm: 0,
    badge: {
      ...config.badge,
      widthMm: preset.faceWidthMm,
      heightMm: preset.faceHeightMm,
      cornerRadiusMm: 0,
    },
  };
}
