// glass.js - bends the background at the edges of the .lens panels, like a thick glass rim.
// Only Chrome and Edge can do this; other browsers keep the plain frosted glass from style.css.
(() => {
  if (!navigator.userAgentData?.brands.some(b => b.brand === 'Chromium')) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.body.appendChild(document.createElementNS(NS, 'svg'));
  svg.setAttribute('style', 'position:absolute;width:0;height:0');

  // Displacement map: red = sideways shift, green = up/down shift, 128 = no shift.
  function map(w, h, radius, rim) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d'), img = ctx.createImageData(w, h);
    const r = Math.min(radius, w / 2, h / 2);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = Math.max(r - x, 0, x - (w - 1 - r)), dy = Math.max(r - y, 0, y - (h - 1 - r));
        let nx = 0, ny = 0, edge;
        if (dx && dy) {                       // rounded corner
          const d = Math.hypot(dx, dy);
          edge = r - d; nx = dx / d; ny = dy / d;
        } else {                              // straight side
          edge = Math.min(x, y, w - 1 - x, h - 1 - y);
          if (edge === x || edge === w - 1 - x) nx = 1; else ny = 1;
        }
        const k = Math.max(0, 1 - Math.max(edge, 0) / rim) ** 2;
        const i = (y * w + x) * 4;
        img.data[i] = 128 - 127 * k * nx * (x < w / 2 ? -1 : 1);
        img.data[i + 1] = 128 - 127 * k * ny * (y < h / 2 ? -1 : 1);
        img.data[i + 2] = 128; img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  document.querySelectorAll('.lens').forEach((el, n) => {
    const filter = svg.appendChild(document.createElementNS(NS, 'filter'));
    filter.id = 'lens' + n;
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    const image = filter.appendChild(document.createElementNS(NS, 'feImage'));
    image.setAttribute('result', 'map');
    const bend = filter.appendChild(document.createElementNS(NS, 'feDisplacementMap'));
    for (const [k, v] of [['in', 'SourceGraphic'], ['in2', 'map'], ['scale', '60'],
                          ['xChannelSelector', 'R'], ['yChannelSelector', 'G']]) bend.setAttribute(k, v);
    new ResizeObserver(() => {
      const w = el.offsetWidth, h = el.offsetHeight;
      image.setAttribute('width', w); image.setAttribute('height', h);
      image.setAttribute('href', map(w, h, parseFloat(getComputedStyle(el).borderTopLeftRadius), 30));
      el.style.backdropFilter = 'url(#lens' + n + ') blur(10px) saturate(180%)';
    }).observe(el);
  });
})();
