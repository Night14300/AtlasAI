"use strict";
// Spotify through the Web API (README 94), signed in with Spotify (PKCE, hub/spotify.js). Same tool names and input names
// Atlas used through Composio, so the glasses' Now playing page and Atlas's chat don't notice the switch. Reading is
// green; playing, pausing, skipping, volume and queueing are yellow (your own music; tiers.toolkitYellow agrees).
// Playback control needs Spotify Premium; Spotify answers 403 without it, and 404 when nothing is open to play on.
const { api, props, int, str, list, HubError } = require("../kit");

const BASE = "https://api.spotify.com/v1";
const URI = /^spotify:(track|episode):[A-Za-z0-9]{22}$/, CONTEXT = /^spotify:(album|artist|playlist|show):[A-Za-z0-9]{22}$/;
const TYPES = ["album", "artist", "playlist", "track", "show", "episode", "audiobook"];
const device = (v) => { const s = str(v).trim(); if (s && !/^[A-Za-z0-9]{8,80}$/.test(s)) throw new HubError("That isn't a Spotify device id (get one from Get available devices).", "bad_args", false); return s; };
const q = (o) => { const p = new URLSearchParams(); Object.keys(o).forEach((k) => { if (o[k] !== "" && o[k] != null) p.set(k, String(o[k])); }); const s = p.toString(); return s ? "?" + s : ""; };
// Spotify's player errors, in plain words.
async function player(ctx, method, path, opts) {
  try { return await api(ctx, method, BASE + path, Object.assign({ body: "" }, opts || {})); }
  catch (e) {
    if (e instanceof HubError && e.code === "item_not_found" && /device|NO_ACTIVE/i.test(e.message)) throw new HubError("Spotify isn't open on any device right now. Start Spotify on a phone, computer or speaker first.", "no_device", false);
    if (e instanceof HubError && e.code === "forbidden" && /premium/i.test(e.message)) throw new HubError("Spotify only lets apps control playback with Spotify Premium.", "forbidden", false);
    throw e;
  }
}
const short = (it) => it && ({ name: it.name, uri: it.uri, id: it.id, type: it.type, artists: (it.artists || []).map((a) => ({ name: a.name })), album: it.album ? { name: it.album.name } : undefined, owner: it.owner ? { display_name: it.owner.display_name } : undefined, duration_ms: it.duration_ms });
const playing = (j) => Object.assign({}, j || {}, { item: j && j.item ? Object.assign(short(j.item), { duration_ms: j.item.duration_ms, show: j.item.show ? { name: j.item.show.name } : undefined }) : null, is_playing: !!(j && j.is_playing), progress_ms: (j && j.progress_ms) || 0, available_markets: undefined });

module.exports = {
  toolkit: "spotify", name: "Spotify", order: 6, auth: "spotify",
  description: "What's playing, and play, pause, skip, volume and queue (playback control needs Premium).",
  actions: {
    SPOTIFY_GET_PLAYBACK_STATE: {
      name: "Get playback state", tier: "green", description: "What's playing, on which device, at what volume and how far in.",
      inputs: props({ market: ["string", "Optional country code, like US."], additional_types: ["string", "track, or track,episode."] }),
      run: async (a, ctx) => { const j = await api(ctx, "GET", BASE + "/me/player" + q({ market: /^[A-Z]{2}$/.test(str(a.market)) ? a.market : "", additional_types: /^(track|episode)(,(track|episode))?$/.test(str(a.additional_types)) ? a.additional_types : "track,episode" }));
        return j && Object.keys(j).length ? playing(j) : { is_playing: false, item: null, device: null, message: "Nothing is playing on Spotify right now." }; }
    },
    SPOTIFY_GET_CURRENTLY_PLAYING_TRACK: {
      name: "Get currently playing", tier: "green", description: "The song or episode playing now.",
      inputs: props({ market: ["string", "Optional country code."], additional_types: ["string", "track, or track,episode."] }),
      run: async (a, ctx) => { const j = await api(ctx, "GET", BASE + "/me/player/currently-playing" + q({ additional_types: "track,episode" })); return j && Object.keys(j).length ? playing(j) : { is_playing: false, item: null, message: "Nothing is playing." }; }
    },
    SPOTIFY_GET_AVAILABLE_DEVICES: {
      name: "Get available devices", tier: "green", description: "The phones, computers and speakers Spotify can play on.",
      inputs: props({}),
      run: async (a, ctx) => { const j = await api(ctx, "GET", BASE + "/me/player/devices"); return { devices: (j.devices || []).map((d) => ({ id: d.id, name: d.name, type: d.type, is_active: !!d.is_active, volume_percent: d.volume_percent })) }; }
    },
    SPOTIFY_SEARCH_FOR_ITEM: {
      name: "Search", tier: "green", description: "Find songs, artists, albums, playlists, shows or episodes. Use the uri to play one.",
      inputs: props({ q: ["string", "What to search for."], type: ["array", "Kinds: album, artist, playlist, track, show, episode."], limit: ["integer", "How many of each kind (at most 10)."], offset: ["integer", "Skip this many."], market: ["string", "Optional country code."] }), required: ["q", "type"],
      validate: (a) => { if (!str(a.q).trim()) throw new HubError("Say what to search for.", "bad_args", false); },
      run: async (a, ctx) => {
        const types = list(a.type).map((t) => t.toLowerCase()).filter((t) => TYPES.indexOf(t) >= 0);
        const j = await api(ctx, "GET", BASE + "/search" + q({ q: str(a.q).slice(0, 200), type: (types.length ? types : ["track"]).join(","), limit: int(a.limit, 5, 1, 10), offset: int(a.offset, 0, 0, 1000), market: /^[A-Z]{2}$/.test(str(a.market)) ? a.market : "" }));
        const out = {}; Object.keys(j || {}).forEach((k) => { out[k] = { items: ((j[k] && j[k].items) || []).filter(Boolean).map(short), total: j[k] && j[k].total }; });
        return out;
      }
    },
    SPOTIFY_START_RESUME_PLAYBACK: {
      name: "Play or resume", tier: "yellow", description: "Resume, or play songs (uris) or an album, artist or playlist (context_uri).",
      inputs: props({ uris: ["array", "spotify:track:... uris to play."], context_uri: ["string", "A spotify:album/artist/playlist/show uri."], offset: ["object", "Where to start in the context: {position} or {uri}."], position_ms: ["integer", "Start this far into the song."], device_id: ["string", "Play on this device (default: the active one)."] }),
      validate: (a) => {
        const uris = list(a.uris); if (uris.some((u) => !URI.test(u))) throw new HubError("uris must be spotify:track:... or spotify:episode:... uris (from Search).", "bad_args", false);
        if (a.context_uri && !CONTEXT.test(str(a.context_uri))) throw new HubError("context_uri must be a spotify:album, artist, playlist or show uri (from Search).", "bad_args", false);
        if (uris.length && a.context_uri) throw new HubError("Give uris or context_uri, not both.", "bad_args", false);
        if (uris.length > 50) throw new HubError("At most 50 songs at once.", "bad_args", false);
        device(a.device_id);
      },
      run: async (a, ctx) => {
        module.exports.actions.SPOTIFY_START_RESUME_PLAYBACK.validate(a);
        const b = {}; const uris = list(a.uris);
        if (uris.length) b.uris = uris; if (a.context_uri) b.context_uri = str(a.context_uri);
        if (a.offset && typeof a.offset === "object") { if (Number.isInteger(a.offset.position)) b.offset = { position: Math.max(0, a.offset.position) }; else if (URI.test(str(a.offset.uri))) b.offset = { uri: str(a.offset.uri) }; }
        if (a.position_ms != null) b.position_ms = int(a.position_ms, 0, 0, 24 * 3600000);
        await player(ctx, "PUT", "/me/player/play" + q({ device_id: device(a.device_id) }), Object.keys(b).length ? { json: b } : {});
        return { ok: true };
      }
    },
    SPOTIFY_PAUSE_PLAYBACK: {
      name: "Pause", tier: "yellow", description: "Pause the music.", inputs: props({ device_id: ["string", "Optional device id."] }),
      run: async (a, ctx) => { await player(ctx, "PUT", "/me/player/pause" + q({ device_id: device(a.device_id) })); return { ok: true }; }
    },
    SPOTIFY_SKIP_TO_NEXT: {
      name: "Next song", tier: "yellow", description: "Skip to the next song.", inputs: props({ device_id: ["string", "Optional device id."] }),
      run: async (a, ctx) => { await player(ctx, "POST", "/me/player/next" + q({ device_id: device(a.device_id) })); return { ok: true }; }
    },
    SPOTIFY_SKIP_TO_PREVIOUS: {
      name: "Previous song", tier: "yellow", description: "Go back to the previous song.", inputs: props({ device_id: ["string", "Optional device id."] }),
      run: async (a, ctx) => { await player(ctx, "POST", "/me/player/previous" + q({ device_id: device(a.device_id) })); return { ok: true }; }
    },
    SPOTIFY_SET_PLAYBACK_VOLUME: {
      name: "Set volume", tier: "yellow", description: "Set the volume, 0 to 100.", inputs: props({ volume_percent: ["integer", "0 to 100."], device_id: ["string", "Optional device id."] }), required: ["volume_percent"],
      validate: (a) => { const n = Number(a.volume_percent); if (!Number.isFinite(n) || n < 0 || n > 100) throw new HubError("volume_percent must be 0 to 100.", "bad_args", false); },
      run: async (a, ctx) => { module.exports.actions.SPOTIFY_SET_PLAYBACK_VOLUME.validate(a); await player(ctx, "PUT", "/me/player/volume" + q({ volume_percent: Math.round(Number(a.volume_percent)), device_id: device(a.device_id) })); return { ok: true, volume_percent: Math.round(Number(a.volume_percent)) }; }
    },
    SPOTIFY_ADD_ITEM_TO_PLAYBACK_QUEUE: {
      name: "Add to queue", tier: "yellow", description: "Add a song or episode to play next (uri from Search).", inputs: props({ uri: ["string", "A spotify:track or spotify:episode uri."], device_id: ["string", "Optional device id."] }), required: ["uri"],
      validate: (a) => { if (!URI.test(str(a.uri))) throw new HubError("uri must be a spotify:track:... or spotify:episode:... uri (from Search).", "bad_args", false); },
      run: async (a, ctx) => { module.exports.actions.SPOTIFY_ADD_ITEM_TO_PLAYBACK_QUEUE.validate(a); await player(ctx, "POST", "/me/player/queue" + q({ uri: str(a.uri), device_id: device(a.device_id) })); return { ok: true }; }
    }
  }
};
