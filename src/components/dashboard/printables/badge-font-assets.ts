import ibmRegular from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url";
import ibmMedium from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff?url";
import ibmSemibold from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff?url";
import ibmBold from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-700-normal.woff?url";
import interRegular from "@fontsource/inter/files/inter-latin-400-normal.woff?url";
import interMedium from "@fontsource/inter/files/inter-latin-500-normal.woff?url";
import interSemibold from "@fontsource/inter/files/inter-latin-600-normal.woff?url";
import interBold from "@fontsource/inter/files/inter-latin-700-normal.woff?url";
import latoRegular from "@fontsource/lato/files/lato-latin-400-normal.woff?url";
import latoBold from "@fontsource/lato/files/lato-latin-700-normal.woff?url";
import montserratRegular from "@fontsource/montserrat/files/montserrat-latin-400-normal.woff?url";
import montserratMedium from "@fontsource/montserrat/files/montserrat-latin-500-normal.woff?url";
import montserratSemibold from "@fontsource/montserrat/files/montserrat-latin-600-normal.woff?url";
import montserratBold from "@fontsource/montserrat/files/montserrat-latin-700-normal.woff?url";
import openSansRegular from "@fontsource/open-sans/files/open-sans-latin-400-normal.woff?url";
import openSansMedium from "@fontsource/open-sans/files/open-sans-latin-500-normal.woff?url";
import openSansSemibold from "@fontsource/open-sans/files/open-sans-latin-600-normal.woff?url";
import openSansBold from "@fontsource/open-sans/files/open-sans-latin-700-normal.woff?url";
import robotoRegular from "@fontsource/roboto/files/roboto-latin-400-normal.woff?url";
import robotoMedium from "@fontsource/roboto/files/roboto-latin-500-normal.woff?url";
import robotoSemibold from "@fontsource/roboto/files/roboto-latin-600-normal.woff?url";
import robotoBold from "@fontsource/roboto/files/roboto-latin-700-normal.woff?url";

export const BADGE_FONT_FAMILIES = [
  "IBM Plex Sans",
  "Inter",
  "Roboto",
  "Open Sans",
  "Lato",
  "Montserrat",
] as const;

export const BADGE_FONTS: {
  family: string;
  weights: Record<400 | 500 | 600 | 700, string>;
}[] = [
  {
    family: "IBM Plex Sans",
    weights: { 400: ibmRegular, 500: ibmMedium, 600: ibmSemibold, 700: ibmBold },
  },
  {
    family: "Inter",
    weights: { 400: interRegular, 500: interMedium, 600: interSemibold, 700: interBold },
  },
  {
    family: "Roboto",
    weights: { 400: robotoRegular, 500: robotoMedium, 600: robotoSemibold, 700: robotoBold },
  },
  {
    family: "Open Sans",
    weights: {
      400: openSansRegular,
      500: openSansMedium,
      600: openSansSemibold,
      700: openSansBold,
    },
  },
  {
    family: "Lato",
    weights: { 400: latoRegular, 500: latoBold, 600: latoBold, 700: latoBold },
  },
  {
    family: "Montserrat",
    weights: {
      400: montserratRegular,
      500: montserratMedium,
      600: montserratSemibold,
      700: montserratBold,
    },
  },
];
