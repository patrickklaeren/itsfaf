// All glyphs share a 24-unit viewBox. Fill comes from the surrounding control.
const paths = {
  music: '<path d="M9 18V5l12-3v13M9 9l12-3"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="15" rx="3" ry="2.5"/>',
  controls: '<path d="M7 6h10q3 0 4 4l1 6c.6 4-3 4-4.5 2l-2.1-2.5H8.6L6.5 18C5 20 1.4 20 2 16l1-6q1-4 4-4Z"/><path d="M6 11h4m-2-2v4m7-1h.05M18 10h.05"/>',
  volume: '<path d="M11 4 5 9H2v6h3l6 5zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="M11 4 5 9H2v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  shrink: '<path d="M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5"/>',
  speed: '<path d="M3 18a10 10 0 1 1 18 0H3Zm9-13v2M5 9l1.5 1M19 9l-1.5 1M4 14h1m14 0h1"/><path d="m12 15 3-5"/><circle cx="12" cy="15" r="1"/>',
  accel: '<path d="m4 6 6 6-6 6m7-12 6 6-6 6m7-12 5 6-5 6"/>',
  wheel: '<circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2"/><path d="M2.5 11q7-4 19 0m-19 1q7 0 8 9m3 0q1-9 8-9"/>',
  bolt: '<path fill="currentColor" stroke="none" d="M12.6 1h7.2l-5.3 8.1h6L6.3 23l3.9-10H4L12.6 1Z"/>',
  play: '<path fill="currentColor" stroke="none" d="M5 3q0-2 2-1l15 9q1 1 0 2l-15 9q-2 1-2-1Z"/>',
  people: '<circle cx="9" cy="8" r="3.4"/><path d="M2 20v-1a6 5 0 0 1 6-5h2a6 5 0 0 1 6 5v1M15 5a3.3 3.3 0 0 1 0 6.4M18 14.4c2 .7 4 2 4 5.6"/>',
  road: '<path d="M7 3 2 21M17 3l5 18M12 3v3m0 4v3m0 4v4"/>',
  flag: '<path d="M4 22V3q4-2 8 0t8 0v11q-4 2-8 0t-8 0"/><path fill="currentColor" stroke="none" d="M4 3q4-2 8 0v5q-4-2-8 0zm8 5q4 2 8 0v6q-4 2-8 0z"/>',
  left: '<path d="m14.5 5-7 7 7 7"/>',
  right: '<path d="m9.5 5 7 7-7 7"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16H3V3h13v1"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  restart: '<path d="M3 5v6h6M3 11a9 9 0 1 1 3 8"/>',
  camera: '<rect x="2" y="7" width="20" height="14" rx="3"/><path d="M7 7l2-4h6l2 4"/><circle cx="12" cy="14" r="4"/>',
  trophy: '<path d="M6 3h12v6q0 6-6 7-6-1-6-7ZM6 6H2q0 6 5 6m11-6h4q0 6-5 6M12 16v5m-4 0h8"/>',
}
export function icon(name: keyof typeof paths) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`
}
