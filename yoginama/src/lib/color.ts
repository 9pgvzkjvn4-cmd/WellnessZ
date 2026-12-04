/** WCAG contrast helpers used for workspace branding (section 6: darken the brand colour if it fails 4.5:1). */
export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [196, 102, 26];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  return "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}

function channel(v: number) {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Darkens a colour step by step until white text and the page background both reach the ratio. */
export function accessibleBrand(hex: string, against: string[] = ["#ffffff", "#f5ecdf"], ratio = 4.5): string {
  let rgb = hexToRgb(hex);
  for (let i = 0; i < 40; i++) {
    const h = rgbToHex(rgb);
    if (against.every((c) => contrast(h, c) >= ratio)) return h;
    rgb = [rgb[0] * 0.93, rgb[1] * 0.93, rgb[2] * 0.93];
  }
  return rgbToHex(rgb);
}

export function isHexColor(v: string) {
  return /^#[0-9a-f]{6}$/i.test(v);
}
