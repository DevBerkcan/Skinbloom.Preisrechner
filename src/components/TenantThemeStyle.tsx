import { darkModeVariant } from "@/lib/color";

const isHexColor = (value: string) => /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(value);

/**
 * Setzt die Mandantenfarben global (auch für Dialoge, die außerhalb des
 * Seiten-Containers gerendert werden) – inklusive aufgehellter Variante
 * für den Darkmode. Die Zuordnung zu --tenant-*-color steht in globals.css.
 */
export function TenantThemeStyle({
  mainColor,
  secondaryColor,
}: {
  mainColor: string;
  secondaryColor: string;
}) {
  // Nur echte Hex-Farben übernehmen, damit nichts in das CSS eingeschleust werden kann.
  const main = isHexColor(mainColor) ? mainColor : "#c49994";
  const secondary = isHexColor(secondaryColor) ? secondaryColor : "#D4A574";

  const css = `:root{--tenant-main-light:${main};--tenant-main-dark:${darkModeVariant(main)};--tenant-secondary-light:${secondary};--tenant-secondary-dark:${darkModeVariant(secondary)};}`;
  return <style dangerouslySetInnerHTML={{ __html: css }} />;
}
