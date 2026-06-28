import ibmRegular from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff?url";
import ibmSemibold from "@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-600-normal.woff?url";
import interRegular from "@fontsource/inter/files/inter-latin-400-normal.woff?url";
import interSemibold from "@fontsource/inter/files/inter-latin-600-normal.woff?url";
import latoRegular from "@fontsource/lato/files/lato-latin-400-normal.woff?url";
import latoSemibold from "@fontsource/lato/files/lato-latin-700-normal.woff?url";
import montserratRegular from "@fontsource/montserrat/files/montserrat-latin-400-normal.woff?url";
import montserratSemibold from "@fontsource/montserrat/files/montserrat-latin-600-normal.woff?url";
import openSansRegular from "@fontsource/open-sans/files/open-sans-latin-400-normal.woff?url";
import openSansSemibold from "@fontsource/open-sans/files/open-sans-latin-600-normal.woff?url";
import robotoRegular from "@fontsource/roboto/files/roboto-latin-400-normal.woff?url";
import robotoSemibold from "@fontsource/roboto/files/roboto-latin-600-normal.woff?url";

export const BADGE_FONT_FAMILIES = [
  "IBM Plex Sans",
  "Inter",
  "Roboto",
  "Open Sans",
  "Lato",
  "Montserrat",
] as const;

export const BADGE_FONTS: { family: string; regular: string; semibold: string }[] = [
  { family: "IBM Plex Sans", regular: ibmRegular, semibold: ibmSemibold },
  { family: "Inter", regular: interRegular, semibold: interSemibold },
  { family: "Roboto", regular: robotoRegular, semibold: robotoSemibold },
  { family: "Open Sans", regular: openSansRegular, semibold: openSansSemibold },
  { family: "Lato", regular: latoRegular, semibold: latoSemibold },
  { family: "Montserrat", regular: montserratRegular, semibold: montserratSemibold },
];
