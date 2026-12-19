export type Track = { opus?: string; mp3?: string };

// Each track is a base name with an Opus (.ogg) primary and an MP3 fallback.
// Every file dropped into ./audio with one of these extensions is picked up at build time.
const files = import.meta.glob('./audio/*.{ogg,mp3}', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>;

const byName = new Map<string, Track>();
for (const [path, url] of Object.entries(files)) {
  const match = path.match(/^\.\/audio\/(.+?)\.(ogg|mp3)$/);
  if (!match) continue;
  const [, name, ext] = match;
  const track = byName.get(name) ?? {};
  if (ext === 'ogg') track.opus = url;
  else track.mp3 = url;
  byName.set(name, track);
}

export const tracks = [...byName.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, track]) => track);

export function pickTrack(): Track | undefined {
  if (tracks.length === 0) return undefined;
  return tracks[Math.floor(Math.random() * tracks.length)];
}

export function trackSource(track: Track, canPlay: (type: string) => string): string | undefined {
  if (track.opus && canPlay('audio/ogg; codecs="opus"')) return track.opus;
  return track.mp3 ?? track.opus;
}
