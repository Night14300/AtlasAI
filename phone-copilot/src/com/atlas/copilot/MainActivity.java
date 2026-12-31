package com.atlas.copilot;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;
import org.json.JSONObject;

public class MainActivity extends Activity {
  private EditText address; private TextView status, code; private Switch on; private Button pair, access; private final Handler ui = new Handler(Looper.getMainLooper()); private volatile String pairing = null;

  private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
  private TextView text(LinearLayout l, String s, int size, int color) { TextView t = new TextView(this); t.setText(s); t.setTextSize(size); t.setTextColor(color); t.setPadding(0, dp(8), 0, dp(8)); l.addView(t); return t; }
  private Button button(LinearLayout l, String s, View.OnClickListener f) { Button b = new Button(this); b.setText(s); b.setAllCaps(false); b.setOnClickListener(f); l.addView(b); return b; }

  @Override protected void onCreate(Bundle b) {
    super.onCreate(b); ScrollView sc = new ScrollView(this); sc.setBackgroundColor(Color.rgb(11, 9, 7)); LinearLayout l = new LinearLayout(this); l.setOrientation(LinearLayout.VERTICAL); l.setPadding(dp(20), dp(20), dp(20), dp(20)); sc.addView(l);
    sc.setOnApplyWindowInsetsListener((v, i) -> { android.graphics.Insets x = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()); v.setPadding(x.left, x.top, x.right, x.bottom); return i; });
    text(l, "Atlas Copilot", 26, Color.rgb(255, 140, 60)); status = text(l, "", 16, Color.WHITE);
    on = new Switch(this); on.setText("Let Atlas use this phone"); on.setTextColor(Color.WHITE); on.setTextSize(17); on.setPadding(0, dp(14), 0, dp(14)); l.addView(on);
    on.setOnClickListener(v -> { Net.prefs(this).edit().putBoolean("on", on.isChecked()).apply(); CopilotService.wake(); show(); });
    text(l, "While this is on, Atlas can look at the screen when you ask, and tap or type only in jobs you approved. A Stop button shows while he works. Turn it off when you don't need it.", 14, Color.LTGRAY);
    text(l, "1. Atlas's address (the one you open on this phone)", 15, Color.WHITE); address = new EditText(this); address.setSingleLine(); address.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI); address.setHint("your-pc.your-tailnet.ts.net"); address.setTextColor(Color.WHITE); address.setHintTextColor(Color.GRAY); address.setText(Net.prefs(this).getString("address", "")); l.addView(address);
    pair = button(l, "Pair with Atlas", v -> pair()); code = text(l, "", 34, Color.rgb(255, 140, 60)); code.setVisibility(View.GONE);
    text(l, "2. Give it access to the screen", 15, Color.WHITE); access = button(l, "Open accessibility settings", v -> startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)));
    text(l, "Choose Atlas Copilot there and switch it on. If Android says the setting is restricted: open Settings, Apps, Atlas Copilot, the three dots, Allow restricted settings, then try again.", 14, Color.LTGRAY); setContentView(sc);
  }
  @Override protected void onResume() { super.onResume(); show(); ui.postDelayed(tick, 1500); }
  @Override protected void onPause() { super.onPause(); ui.removeCallbacks(tick); }
  private final Runnable tick = new Runnable() { public void run() { show(); ui.postDelayed(this, 1500); } };
  private void show() {
    boolean paired = !Net.prefs(this).getString("key", "").isEmpty(), ok = CopilotService.running(), o = Net.prefs(this).getBoolean("on", false); on.setChecked(o); on.setEnabled(paired);
    if (pairing == null) status.setText(!paired ? "Not paired yet." : !ok ? "Paired. Screen access is still off (step 2)." : !o ? "Ready, and switched off." : CopilotService.state()); pair.setText(paired ? "Pair again" : "Pair with Atlas"); access.setText(ok ? "Screen access is on" : "Open accessibility settings");
  }
  private void pair() {
    String a = Net.address(address.getText().toString()); if (a == null) { status.setText("That isn't Atlas's address. It ends in .ts.net."); return; }
    Net.prefs(this).edit().putString("address", a).remove("key").apply(); final String mine = "p" + System.nanoTime(); pairing = mine; status.setText("Asking Atlas for a code...");
    new Thread(() -> {
      String end = "The code ran out. Try again.";
      try {
        Net.Answer r = Net.post(this, "pair/start", new JSONObject().put("name", android.os.Build.MODEL), 15); if (r.code != 200) throw new Exception(r.json.optString("error", "Atlas answered " + r.code + "."));
        final String c = r.json.getString("code"), id = r.json.getString("id"); ui.post(() -> { code.setText(c.substring(0, 3) + " " + c.substring(3)); code.setVisibility(View.VISIBLE); status.setText("Type this code in the Copilot tab on your PC."); });
        for (int i = 0; i < 140 && mine.equals(pairing); i++) { Thread.sleep(2000); Net.Answer k; try { k = Net.post(this, "pair/check", new JSONObject().put("id", id), 15); } catch (java.io.IOException e) { continue; } if (k.code != 200) break; if (k.json.has("key")) { Net.prefs(this).edit().putString("key", k.json.getString("key")).apply(); end = "Paired."; break; } }
      } catch (Exception e) { end = "That didn't work: " + e.getMessage(); }
      final String t = end; if (mine.equals(pairing)) ui.post(() -> { pairing = null; code.setVisibility(View.GONE); show(); if (!t.equals("Paired.")) status.setText(t); CopilotService.wake(); });
    }).start();
  }
}
