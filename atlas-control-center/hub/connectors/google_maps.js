"use strict";
// Google Maps travel times through the Routes API (computeRoutes), signed in with an API key from the Google Cloud project.
// The key goes in a header (X-Goog-Api-Key), never in the address, so it can't end up in a log line.
const { api, props, str, HubError } = require("../kit");

const MODES = ["DRIVE", "BICYCLE", "WALK", "TWO_WHEELER", "TRANSIT"];
const PREFS = ["TRAFFIC_UNAWARE", "TRAFFIC_AWARE", "TRAFFIC_AWARE_OPTIMAL"];
function place(v, field) {
  const s = str(v).trim();
  if (!s || s.length > 300) throw new HubError(field + " must be an address or \"lat,lon\" (at most 300 characters).", "bad_args", false);
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s);
  return m ? { location: { latLng: { latitude: Number(m[1]), longitude: Number(m[2]) } } } : { address: s };
}

module.exports = {
  toolkit: "google_maps", name: "Google Maps", order: 4, auth: "key", secret: "google_maps_key",
  description: "Travel times with live traffic (for leave-by alerts).",
  authHeaders: (key) => ({ "X-Goog-Api-Key": key }),
  actions: {
    GOOGLE_MAPS_GET_ROUTE: {
      name: "Get route", tier: "green", description: "How long it takes to get from one place to another, with traffic.",
      inputs: props({ origin_address: ["string", "From: an address or \"lat,lon\"."], destination_address: ["string", "To: an address or \"lat,lon\"."], travel_mode: ["string", "DRIVE (default), BICYCLE, WALK, TWO_WHEELER or TRANSIT."], routing_preference: ["string", "TRAFFIC_AWARE (default for driving), TRAFFIC_AWARE_OPTIMAL or TRAFFIC_UNAWARE."], field_mask: ["string", "Which fields to return (default routes.duration,routes.distanceMeters)."] }), required: ["origin_address", "destination_address"],
      run: async (a, ctx) => {
        const mode = MODES.indexOf(str(a.travel_mode).toUpperCase()) >= 0 ? str(a.travel_mode).toUpperCase() : "DRIVE";
        const body = { origin: place(a.origin_address, "origin_address"), destination: place(a.destination_address, "destination_address"), travelMode: mode };
        if (mode === "DRIVE" || mode === "TWO_WHEELER") body.routingPreference = PREFS.indexOf(str(a.routing_preference).toUpperCase()) >= 0 ? str(a.routing_preference).toUpperCase() : "TRAFFIC_AWARE";
        const mask = /^[A-Za-z0-9_.,*]{1,300}$/.test(str(a.field_mask)) ? str(a.field_mask) : "routes.duration,routes.distanceMeters";
        return { response_data: await api(ctx, "POST", "https://routes.googleapis.com/directions/v2:computeRoutes", { json: body, headers: { "X-Goog-FieldMask": mask } }) };
      }
    }
  }
};
