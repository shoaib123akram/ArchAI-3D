// Resolve concrete colors for canvases and standalone SVG exports.
export function themeColors() {
  const theme = getComputedStyle(document.documentElement);
  return name => theme.getPropertyValue("--" + name).trim();
}
