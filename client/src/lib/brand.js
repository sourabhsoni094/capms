import { contrastRatio, DEFAULT_PRIMARY_COLOR, hexToHsl, hslToHex } from '@capms/shared';

const DARK_PAGE = hslToHex({ h: 222, s: 47, l: 7 }); // --background in dark mode (index.css)

const css = ({ h, s, l }) => `${h} ${s}% ${l}%`;

/** Same hue, lightened until it reads on the dark page. */
export function darkModeShade(hex) {
  const hsl = hexToHsl(hex);
  let l = Math.max(hsl.l, 55);
  while (l < 95 && contrastRatio(hslToHex({ ...hsl, l }), DARK_PAGE) < 5) l += 1;
  return { ...hsl, l };
}

/** Put the brand colour and browser tab icon in place. The default colour is already in index.css. */
export function applyBrand({ primaryColor, favicon }, assetUrl) {
  let style = document.getElementById('brand');
  if (!style) {
    style = document.createElement('style');
    style.id = 'brand';
    document.head.append(style);
  }
  const light = css(hexToHsl(primaryColor));
  const dark = css(darkModeShade(primaryColor));
  style.textContent = primaryColor === DEFAULT_PRIMARY_COLOR ? '' : `:root{--primary:${light};--ring:${light}} .dark{--primary:${dark};--ring:${dark}}`;

  const icon = document.querySelector('link[rel="icon"]');
  if (icon) {
    icon.removeAttribute('type');
    icon.href = favicon ? assetUrl(favicon) : '/favicon.svg';
  }
}
