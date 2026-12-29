// Значки, которых нет в наборе Android-приложения (icons.js создаётся скриптом).
const draw = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const cloud = (dy) => `<path transform="translate(0 ${dy})" d="M7 17.500h9.500a3.800 3.800 0 0 0 .500-7.600 5.200 5.200 0 0 0-10-1A4.400 4.400 0 0 0 7 17.500z"/>`;

/** Светильник: rest - корпус и лучи, shade - то, что светится; у горящего плафон залит. */
const light = (name, rest, shade) => ({ [name]: draw(rest + shade), [name + '_lit']: draw(rest + `<g fill="currentColor">${shade}</g>`) });
const LIGHTS = {
  ...light('light_spot', '<path d="M3.500 5h17M12 15v4.500M7 13.500l-2.300 3.700M17 13.500l2.300 3.700"/>', '<path d="M7.500 5h9v2.300a4.500 4.500 0 0 1-9 0z"/>'),
  ...light('light_track', '<path d="M2 4h20M6.500 4v4M17.500 4v4"/>', '<path d="M4 8h5.500l-1 7.500-5.400-1.300zM14.500 8H20l.900 6.200-5.400 1.300z"/>'),
  ...light('light_strip', '<path d="M5 13.500l-.700 4M9.700 13.500l-.200 5M14.300 13.500l.200 5M19 13.500l.700 4"/>', '<rect x="2.500" y="5.500" width="19" height="4.500" rx="2.200"/>'),
  ...light('light_chandelier', '<path d="M12 2.500v5.500M12 12.500V19M4.500 14.500c0 3.300 3.500 4.500 7.500 4.500s7.500-1.200 7.500-4.500"/>', '<path d="M2.300 14.500l1-4h2.400l1 4zM17.300 14.500l1-4h2.400l1 4zM9.500 12.500l1.200-4.500h2.600l1.200 4.500z"/>'),
  ...light('light_pendant', '<path d="M12 2.500V9M10 19.500a2.200 2.200 0 0 0 4 0"/>', '<path d="M4.500 16.500a7.500 7.500 0 0 1 15 0z"/>'),
  ...light('light_linear', '<path d="M7 2.500V8M17 2.500V8M7 16v3M12 16v4M17 16v3"/>', '<rect x="2.500" y="8" width="19" height="4" rx="1"/>'),
  ...light('light_panel', '<rect x="3.500" y="3.500" width="17" height="17" rx="2"/>', '<rect x="7.500" y="7.500" width="9" height="9" rx="1"/>'),
  ...light('light_sconce', '<path d="M4 4.500v15M4 16.500h8.500V12"/>', '<path d="M7.500 12l2.300-7h5.400l2.300 7z"/>'),
  ...light('light_floor', '<path d="M12 10.500V20.500M8 20.500h8"/>', '<path d="M5.500 10.500l2.500-7h8l2.500 7z"/>'),
  ...light('light_flood', '<path d="M9 13v5M5.500 18h7M18.500 5.500l2.500-1.500M19 8.500h2.500M18.500 11.500l2.500 1.500"/>', '<rect x="3" y="4" width="12.500" height="9" rx="1.500"/>'),
  ...light('light_stairs', '<path d="M2.500 21.500v-4.500h6v-4.500h6V8h7v13.500zM6.500 2v.010M2 6.500h.010M10.800 6.500h.010M3.300 3.300h.010M9.700 3.300h.010"/>', '<circle cx="6.500" cy="7" r="2.300"/>'),
};

export const EXTRA_ICONS = {
  ...LIGHTS,
  ic_door: draw('<path d="M6 21V4.500A1.500 1.500 0 0 1 7.500 3h9A1.500 1.500 0 0 1 18 4.500V21M3.500 21h17M14.500 11.500v1.800"/>'),
  ic_nolink: draw('<path d="M4 4l16 16M12 19h.01M8.500 15.500a5 5 0 0 1 6 -.700M5 12a10 10 0 0 1 4.200-2.500M2.500 8.500A14 14 0 0 1 6 6.200M11 5.100a14 14 0 0 1 10.500 3.400M14.500 9.400A10 10 0 0 1 19 12"/>'),
  help: draw('<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.500 9.500a2.500 2.500 0 1 1 3.500 2.300c-.700.300-1 .800-1 1.700M12 16.500h.01"/>'),
  ic_lock: draw('<path d="M6 11h12a1.500 1.500 0 0 1 1.500 1.500v7A1.500 1.500 0 0 1 18 21H6a1.500 1.500 0 0 1-1.500-1.500v-7A1.500 1.500 0 0 1 6 11zM8 11V7.500a4 4 0 0 1 8 0V11M12 15v2.500"/>'),
  calendar: draw('<path d="M5 5.500h14a1.500 1.500 0 0 1 1.500 1.500v11.500A1.500 1.500 0 0 1 19 20H5a1.500 1.500 0 0 1-1.500-1.500V7A1.500 1.500 0 0 1 5 5.500zM3.500 10h17M8 3.500v4M16 3.500v4"/>'),
  report: draw('<path d="M4 4v16h16M7.500 15.500l3.500-4.500 3 2.500 4.500-6"/>'),
  drop: draw('<path d="M12 3.600C15.900 8 18 10.900 18 13.400a6 6 0 0 1-12 0C6 10.900 8.100 8 12 3.600z"/>'),
  smoke: draw('<path d="M4 17.500h13a3 3 0 0 0 0-6M4 13.500h8a3 3 0 1 0-3-3M4 21h9"/>'),
  ok: draw('<path stroke-width="2.200" d="M5 12.500l4.500 4.500L19 7.500"/>'),
  warn: draw('<path d="M12 4.500L21 19.500H3zM12 10v4.500M12 17.200v.01"/>'),
  scene: draw('<path d="M12 3.500l2 5.500 5.500 2-5.500 2-2 5.500-2-5.500-5.500-2 5.500-2zM19 16.500v4M17 18.500h4"/>'),
  tune: draw('<path d="M4 7.500h9M17 7.500h3M4 16.500h3M11 16.500h9M15 5.300a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400M9 14.300a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400"/>'),
  dots: draw('<path stroke-width="3.200" d="M5 12h.01M12 12h.01M19 12h.01"/>'),
  moon: draw('<path d="M19 14.500A7.500 7.500 0 0 1 9.500 5a7.500 7.500 0 1 0 9.500 9.500z"/>'),
  cloud: draw(cloud(0)),
  rain: draw(`${cloud(-3)}<path d="M8.500 17.500l-1 3M12.500 17.500l-1 3M16.500 17.500l-1 3"/>`),
  snow: draw(`${cloud(-3)}<path stroke-width="2.400" d="M8 18.500h.01M12 20.500h.01M16 18.500h.01"/>`),
};

/** Значок погоды по состоянию weather.*; ночью вместо солнца луна. */
export function weatherIcon(condition, night) {
  const c = String(condition ?? '');
  if (/snow/.test(c)) return 'snow';
  if (/rain|pour|hail|light/.test(c)) return 'rain';
  if (/^cloudy|fog/.test(c)) return 'cloud';
  return night || c === 'clear-night' ? 'moon' : 'ic_sun';
}
