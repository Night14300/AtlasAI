package com.atlas.copilot;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** The line to Atlas. The phone always calls Atlas; nothing can call the phone. */
final class Net {
  static SharedPreferences prefs(Context c) { return c.getSharedPreferences("copilot", Context.MODE_PRIVATE); }

  /** Only Atlas's Tailscale address, or this phone itself over a test cable. Null if it is anything else. */
  static String address(String s) {
    s = s == null ? "" : s.trim(); if (s.isEmpty()) return null; if (!s.contains("://")) s = "https://" + s;
    try { URL u = new URL(s); String h = u.getHost().toLowerCase(); if (u.getProtocol().equals("https") && h.endsWith(".ts.net")) return "https://" + h + (u.getPort() > 0 ? ":" + u.getPort() : ""); if (h.equals("127.0.0.1") && u.getPort() > 0) return "http://127.0.0.1:" + u.getPort(); } catch (Exception e) { /* not an address */ }
    return null;
  }
  static final class Answer { int code; JSONObject json = new JSONObject(); }
  static Answer post(Context c, String path, JSONObject body, int seconds) throws Exception {
    SharedPreferences p = prefs(c); HttpURLConnection h = (HttpURLConnection) new URL(p.getString("address", "") + "/desk-phone/" + path).openConnection(); Answer a = new Answer();
    try {
      h.setRequestMethod("POST"); h.setConnectTimeout(8000); h.setReadTimeout(seconds * 1000); h.setInstanceFollowRedirects(false); h.setDoOutput(true); h.setRequestProperty("Content-Type", "application/json"); String key = p.getString("key", ""); if (!key.isEmpty()) h.setRequestProperty("Authorization", "Bearer " + key);
      h.getOutputStream().write(body.toString().getBytes("UTF-8")); a.code = h.getResponseCode(); InputStream in = a.code < 400 ? h.getInputStream() : h.getErrorStream();
      if (in != null) { ByteArrayOutputStream o = new ByteArrayOutputStream(); byte[] b = new byte[8192]; int n; while ((n = in.read(b)) > 0 && o.size() < 2000000) o.write(b, 0, n); try { a.json = new JSONObject(o.toString("UTF-8")); } catch (Exception e) { /* not JSON */ } }
    } finally { h.disconnect(); }
    return a;
  }
}
