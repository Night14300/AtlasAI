package com.atlas.copilot;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Rect;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import android.view.Display;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.widget.Button;
import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/** Reads the screen and taps, only on a command from the paired Atlas and only while the person's switch is on. It keeps its own list of
 *  what is off limits, so a mistake on the PC's side can't get past the phone. */
public class CopilotService extends AccessibilityService {
  private static volatile CopilotService me; private static volatile String state = "Connecting...";
  private static final Object bell = new Object();
  static boolean running() { return me != null; }
  static String state() { return state; }
  static void wake() { synchronized (bell) { bell.notifyAll(); } }

  private static final Pattern BLOCKED = Pattern.compile("^(com\\.android\\.settings|com\\.google\\.android\\.packageinstaller|com\\.android\\.packageinstaller|com\\.google\\.android\\.permissioncontroller|com\\.android\\.permissioncontroller|com\\.android\\.vending|com\\.termux.*|org\\.chromium\\.webapk\\..*|com\\.atlas\\.copilot|com\\.android\\.systemui|com\\.samsung\\.android\\.(settings|app\\.settings.*|spay.*)|com\\.google\\.android\\.apps\\.(walletnfcrel|authenticator2)|.*(bank|wallet|paypal|venmo|squareup\\.cash|coinbase|bitwarden|onepassword|agilebits|lastpass|dashlane|keepass|authenticator|authy).*)$", Pattern.CASE_INSENSITIVE);
  private static final Pattern OWN = Pattern.compile("(^|[\\s/.])[\\w-]+\\.ts\\.net\\b|\\b127\\.0\\.0\\.1|\\blocalhost\\b", Pattern.CASE_INSENSITIVE);

  private final Handler ui = new Handler(Looper.getMainLooper()); private volatile boolean alive; private WindowManager wm; private Button stop; private Pointer pointer; private final List<AccessibilityNodeInfo> last = new ArrayList<>(); private final List<String> names = new ArrayList<>(); private String lastApp = "";
  private boolean on() { return Net.prefs(this).getBoolean("on", false) && !Net.prefs(this).getString("key", "").isEmpty(); }

  @Override protected void onServiceConnected() { me = this; alive = true; wm = getSystemService(WindowManager.class); new Thread(this::loop, "atlas").start(); }
  @Override public void onDestroy() { alive = false; me = null; wake(); clear(); super.onDestroy(); }
  @Override public void onAccessibilityEvent(AccessibilityEvent e) { }
  @Override public void onInterrupt() { }

  private void loop() {
    int bad = 0;
    while (alive) {
      try {
        if (!on()) { state = "Switched off."; ui.post(this::clear); synchronized (bell) { bell.wait(30000); } continue; }
        Net.Answer a = Net.post(this, "poll", new JSONObject(), 40);
        if (a.code == 401) { state = "Atlas doesn't know this phone any more. Pair again."; Net.prefs(this).edit().remove("key").putBoolean("on", false).apply(); continue; }
        if (a.code != 200) { state = a.json.optString("error", "Atlas answered " + a.code + "."); Thread.sleep(10000); continue; }
        state = "Connected to Atlas."; bad = 0; JSONObject c = a.json.optJSONObject("cmd"); if (c == null) continue; JSONObject r; try { r = on() ? run(c) : no("The switch on the phone is off."); } catch (Exception e) { r = no(e.getMessage() == null ? e.toString() : e.getMessage()); }
        r.put("id", c.optInt("id")); Net.post(this, "result", r, 30);
      } catch (InterruptedException e) { return; } catch (Exception e) { state = "Can't reach Atlas. Is Tailscale on?"; bad++; try { synchronized (bell) { bell.wait(Math.min(60000, 3000L * bad)); } } catch (InterruptedException x) { return; } }
    }
  }
  private static JSONObject no(String why) throws org.json.JSONException { return new JSONObject().put("ok", false).put("error", why); }
  private static JSONObject yes() throws org.json.JSONException { return new JSONObject().put("ok", true); }

  private JSONObject run(JSONObject c) throws Exception {
    String what = c.optString("do");
    if (what.equals("done")) { ui.post(this::clear); return yes(); }
    if (what.equals("open")) return open(c.optString("app"));
    AccessibilityNodeInfo root = getRootInActiveWindow(); for (int k = 0; root == null && k < 16; k++) { Thread.sleep(400); root = getRootInActiveWindow(); } if (root == null) return no("The screen can't be read. The phone may be locked, or showing a permission question that only you can answer."); String app = String.valueOf(root.getPackageName());
    if (what.equals("screen")) { JSONObject r = screen(root, app); if (c.optBoolean("shot") && r.optString("off").isEmpty()) r.put("jpg", shot()); return r; }
    String off = off(root, app); if (!off.isEmpty()) return no(off); if (stop == null) ui.post(this::showStop);
    if (what.equals("back")) return performGlobalAction(GLOBAL_ACTION_BACK) ? yes() : no("Back didn't work.");
    if (what.equals("scroll")) { AccessibilityNodeInfo s = scroller(root); if (s != null && s.performAction(AccessibilityNodeInfo.ACTION_SCROLL_FORWARD)) return yes(); return no("There is nothing to scroll."); }
    int i = c.optInt("i", -1); if (!app.equals(lastApp) || i < 0 || i >= last.size()) return no("The screen changed."); AccessibilityNodeInfo n = last.get(i); if (!n.refresh() || !name(n).equals(names.get(i))) return no("That item changed meanwhile."); if (n.isPassword()) return no("That is a password field.");
    Rect b = new Rect(); n.getBoundsInScreen(b); move(b.centerX(), b.centerY()); Thread.sleep(650); if (!on()) return no("The switch on the phone is off.");
    if (what.equals("type")) { Bundle x = new Bundle(); x.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, c.optString("text")); n.performAction(AccessibilityNodeInfo.ACTION_FOCUS); if (!n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, x)) return no("The field didn't take the text."); Thread.sleep(250); n.refresh(); return String.valueOf(n.getText()).contains(c.optString("text")) ? yes() : no("The text didn't stay in the field."); }
    if (what.equals("tap")) { for (AccessibilityNodeInfo t = n; t != null; t = t.getParent()) if (t.isClickable()) { if (t.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return yes(); break; } return tap(b.centerX(), b.centerY()) ? yes() : no("The tap didn't work."); }
    return no("Unknown command.");
  }
  /** Why this screen is off limits, or "". */
  private String off(AccessibilityNodeInfo root, String app) { if (BLOCKED.matcher(app).matches()) return "That app is off limits."; return ownPage(root, 0) ? "That is Atlas's own page. Its buttons are only for you." : ""; }
  private boolean ownPage(AccessibilityNodeInfo n, int depth) { if (n == null || depth > 25) return false; String id = String.valueOf(n.getViewIdResourceName()); if ((id.contains("url") || id.contains("address") || id.contains("location") || id.contains("toolbar")) && OWN.matcher(String.valueOf(n.getText())).find()) return true; for (int i = 0; i < n.getChildCount(); i++) if (ownPage(n.getChild(i), depth + 1)) return true; return false; }

  private static String name(AccessibilityNodeInfo n) {
    if (n.isPassword()) return n.getHintText() == null ? "password" : n.getHintText().toString(); CharSequence d = n.getContentDescription(), t = n.getText(), h = n.getHintText(); if (n.isEditable()) return h != null && h.length() > 0 ? h.toString() : d != null ? d.toString() : ""; if (d != null && d.length() > 0) return d.toString(); if (t != null && t.length() > 0) return t.toString();
    StringBuilder s = new StringBuilder(); if (n.isClickable()) under(n, s, 0); return s.toString().trim();
  }
  private static void under(AccessibilityNodeInfo n, StringBuilder s, int depth) { if (depth > 5 || s.length() > 120) return; for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo k = n.getChild(i); if (k == null || k.isPassword()) continue; CharSequence t = k.getText() != null && k.getText().length() > 0 ? k.getText() : k.getContentDescription(); if (t != null) s.append(t).append(' '); under(k, s, depth + 1); } }
  private JSONObject screen(AccessibilityNodeInfo root, String app) throws Exception {
    last.clear(); names.clear(); lastApp = app; JSONArray l = new JSONArray(); String label = app; try { label = getPackageManager().getApplicationLabel(getPackageManager().getApplicationInfo(app, 0)).toString(); } catch (Exception e) { /* keep the package name */ }
    String off = off(root, app); JSONObject r = yes().put("app", app).put("name", label).put("off", off); if (!off.isEmpty()) return no(off); walk(root, l, 0); return r.put("items", l);
  }
  private void walk(AccessibilityNodeInfo n, JSONArray l, int depth) throws Exception {
    if (n == null || depth > 40 || l.length() >= 200) return; if (n.isVisibleToUser()) { String s = name(n); boolean can = n.isClickable() || n.isEditable() || n.isCheckable();
      if ((can || (n.getText() != null && n.getText().length() > 1)) && (!s.isEmpty() || n.isEditable())) { String id = n.getViewIdResourceName() == null ? "" : n.getViewIdResourceName(); JSONObject o = new JSONObject().put("i", last.size()).put("type", n.isEditable() ? "field" : n.isCheckable() ? "checkbox" : can ? "button" : "text").put("name", s.length() > 160 ? s.substring(0, 160) : s).put("id", id.substring(id.indexOf('/') + 1)).put("can", n.isEnabled()).put("pw", n.isPassword()); if (n.isEditable() && !n.isPassword() && n.getText() != null && !(n.isShowingHintText() && n.getText().toString().contentEquals(n.getHintText() == null ? "" : n.getHintText()))) o.put("value", n.getText().toString()); l.put(o); last.add(n); names.add(s); } }
    for (int i = 0; i < n.getChildCount(); i++) walk(n.getChild(i), l, depth + 1);
  }
  private AccessibilityNodeInfo scroller(AccessibilityNodeInfo n) { if (n == null) return null; if (n.isScrollable() && n.isVisibleToUser()) return n; for (int i = 0; i < n.getChildCount(); i++) { AccessibilityNodeInfo s = scroller(n.getChild(i)); if (s != null) return s; } return null; }

  private JSONObject open(String want) throws Exception {
    want = want.toLowerCase().trim(); ResolveInfo hit = null; int best = 0; for (ResolveInfo r : getPackageManager().queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) { String s = r.loadLabel(getPackageManager()).toString().toLowerCase(); int v = s.equals(want) ? 3 : s.startsWith(want) ? 2 : s.contains(want) ? 1 : 0; if (v > best) { best = v; hit = r; } }
    if (hit == null) return no("There is no app called \"" + want + "\" on the phone."); if (BLOCKED.matcher(hit.activityInfo.packageName).matches()) return no("That app is off limits."); if (stop == null) ui.post(this::showStop);
    startActivity(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setClassName(hit.activityInfo.packageName, hit.activityInfo.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return yes().put("name", hit.loadLabel(getPackageManager()).toString());
  }
  private boolean tap(int x, int y) throws InterruptedException { Path p = new Path(); p.moveTo(x, y); CountDownLatch d = new CountDownLatch(1); boolean[] ok = { false }; dispatchGesture(new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, 60)).build(), new GestureResultCallback() { @Override public void onCompleted(GestureDescription g) { ok[0] = true; d.countDown(); } @Override public void onCancelled(GestureDescription g) { d.countDown(); } }, ui); d.await(3, TimeUnit.SECONDS); return ok[0]; }
  private String shot() throws InterruptedException {
    CountDownLatch d = new CountDownLatch(1); String[] out = { "" }; takeScreenshot(Display.DEFAULT_DISPLAY, getMainExecutor(), new TakeScreenshotCallback() {
      @Override public void onSuccess(ScreenshotResult s) { try (android.hardware.HardwareBuffer hb = s.getHardwareBuffer()) { Bitmap b = Bitmap.wrapHardwareBuffer(hb, s.getColorSpace()).copy(Bitmap.Config.ARGB_8888, false); int h = Math.min(1500, b.getHeight()), w = b.getWidth() * h / b.getHeight(); ByteArrayOutputStream o = new ByteArrayOutputStream(); Bitmap.createScaledBitmap(b, w, h, true).compress(Bitmap.CompressFormat.JPEG, 75, o); out[0] = Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP); } catch (Exception e) { /* no picture */ } d.countDown(); }
      @Override public void onFailure(int c) { d.countDown(); } }); d.await(6, TimeUnit.SECONDS); return out[0];
  }

  /* ---- what the person sees: a Stop button and his pointer ---- */
  private WindowManager.LayoutParams layer(int w, int h, int flags) { return new WindowManager.LayoutParams(w, h, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY, flags | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT); }
  private void showStop() { if (stop != null || !alive) return; stop = new Button(this); stop.setText("Stop Atlas"); stop.setAllCaps(false); stop.setTextColor(Color.WHITE); stop.setBackgroundColor(Color.rgb(150, 35, 25)); stop.setOnClickListener(v -> { clear(); new Thread(() -> { try { Net.post(this, "stop", new JSONObject(), 10); } catch (Exception e) { Net.prefs(this).edit().putBoolean("on", false).apply(); } }).start(); }); WindowManager.LayoutParams p = layer(-2, -2, 0); p.gravity = Gravity.BOTTOM | Gravity.END; p.y = 260; p.x = 24; wm.addView(stop, p); }
  private void move(int x, int y) { ui.post(() -> { if (pointer == null) { pointer = new Pointer(); WindowManager.LayoutParams p = layer(-1, -1, WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN); p.alpha = 0.8f; p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS; wm.addView(pointer, p); } pointer.go(x, y); }); }
  private void clear() { if (stop != null) { wm.removeView(stop); stop = null; } if (pointer != null) { wm.removeView(pointer); pointer = null; } }
  private final class Pointer extends View {
    float x = 300, y = 900; final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG), edge = new Paint(Paint.ANTI_ALIAS_FLAG); final Path arrow = new Path();
    Pointer() { super(CopilotService.this); fill.setColor(Color.rgb(255, 120, 30)); edge.setColor(Color.WHITE); edge.setStyle(Paint.Style.STROKE); edge.setStrokeWidth(5); float[] a = { 0, 0, 0, 80, 20, 62, 34, 92, 48, 86, 34, 57, 60, 55 }; arrow.moveTo(a[0], a[1]); for (int i = 2; i < a.length; i += 2) arrow.lineTo(a[i], a[i + 1]); arrow.close(); }
    void go(float tx, float ty) { float sx = x, sy = y; android.animation.ValueAnimator v = android.animation.ValueAnimator.ofFloat(0, 1); v.setDuration(550); v.addUpdateListener(q -> { float k = (float) q.getAnimatedValue(); x = sx + (tx - sx) * k; y = sy + (ty - sy) * k; invalidate(); }); v.start(); }
    @Override protected void onDraw(Canvas c) { c.save(); c.translate(x, y); c.drawPath(arrow, fill); c.drawPath(arrow, edge); c.restore(); }
  }
}
