package home.haohaochang.tv;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Base64;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Native TV entry point. No WebView or Javascript bridge is instantiated. */
public final class MainActivity extends Activity {
  private interface Enter { void accept(boolean own); }
  private FrameLayout root;
  private NativeRoom room;
  private RoomApi connectionApi;
  private AlertDialog passwordDialog;
  private TvSettings menuDialog;
  private SharedPreferences preferences;

  private LanDiscovery discovery;
  private String server = "";
  private boolean destroyed, resumed;
  private int generation;
  private long exitPressedAt;
  private final AppUpdater updater = new AppUpdater(this);
  private final Handler handler = new Handler(Looper.getMainLooper());
  private final ExecutorService executor = Executors.newFixedThreadPool(2);

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);

    setRequestedOrientation(CarLinkLaunch.orientation(getIntent(), isTelevision()));
    if (Build.VERSION.SDK_INT >= 33)
      getOnBackInvokedDispatcher()
          .registerOnBackInvokedCallback(
              android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    immersive();
    preferences = getSharedPreferences("connection", MODE_PRIVATE);
    root = new FrameLayout(this);
    root.setBackgroundColor(TvStyle.BACKGROUND);
    setContentView(root);
    server = preferences.getString("server", "");
    if (server.isEmpty()) discover();
    else connect(server);
  }

  private void immersive() {
    if (android.os.Build.VERSION.SDK_INT >= 28) {
      android.view.WindowManager.LayoutParams attrs = getWindow().getAttributes();
      attrs.layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
      getWindow().setAttributes(attrs);
    }
    getWindow()
        .getDecorView()
        .setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
  }

  private void reset() {
    if (menuDialog != null) menuDialog.dismiss();
    if (passwordDialog != null) passwordDialog.dismiss();
    generation++;
    handler.removeCallbacksAndMessages(null);
    if (discovery != null) {
      discovery.cancel();
      discovery = null;
    }
    if (room != null) {
      room.close();
      room = null;
    }
    if (connectionApi != null) {
      connectionApi.close();
      connectionApi = null;
    }
    root.removeAllViews();
  }

  private void connect(String address) {
    try {
      server = ConnectionPolicy.normalize(address);
    } catch (IllegalArgumentException error) {
      settings();
      return;
    }
    reset();
    int current = generation;
    String token = preferences.getString("token:" + server, "");
    RoomApi api = new RoomApi(server, token);
    connectionApi = api;
    ConnectionScreen loading = screen("正在连接你的歌房", "连接 NAS 后即可在电视上点歌、查看歌词和播放。");
    loading.loading(server);
    root.addView(loading, new FrameLayout.LayoutParams(-1, -1));
    android.view.inputmethod.InputMethodManager keyboard =
        (android.view.inputmethod.InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
    if (keyboard != null) keyboard.hideSoftInputFromWindow(root.getWindowToken(), 0);
    executor.execute(
        () -> {
          try {
            api.json("/api/health", null);
            if (!token.isEmpty()) api.json("/api/state", null);
            handler.post(
                () -> {
                  if (stale(current)) return;
                  preferences.edit().putString("server", server).apply();
                  if (token.isEmpty()) pair();
                  else openRoom(api);
                });
          } catch (Exception error) {
            handler.post(
                () -> {
                  if (stale(current)) return;
                  if (RoomSession.auth(error)) {
                    preferences.edit().remove("token:" + server).apply();
                    api.token = "";
                    pair();
                  } else failed("暂时连不上歌房", RoomSession.message(error));
                });
          }
        });
  }

  private boolean stale(int current) {
    return destroyed || generation != current;
  }

  private boolean isTelevision() {
    return (getResources().getConfiguration().uiMode
        & android.content.res.Configuration.UI_MODE_TYPE_MASK)
        == android.content.res.Configuration.UI_MODE_TYPE_TELEVISION;
  }

  private void chooseRoom(RoomApi api) {
    int current = ++generation;
    handler.removeCallbacksAndMessages(null);
    root.removeAllViews();
    LinearLayout panel = new LinearLayout(this);
    panel.setOrientation(LinearLayout.VERTICAL);
    panel.setGravity(Gravity.CENTER);
    panel.setPadding(dp(24), dp(24), dp(24), dp(24));
    root.addView(panel, new FrameLayout.LayoutParams(-1, -1));
    panel.addView(TvStyle.text(this, "今天在哪个歌房唱？", 24, TvStyle.INK));
    TextView hint = TvStyle.text(this, "独立歌房互不打扰；加入已有歌房后可接管播放。", 14, TvStyle.MUTED);
    hint.setPadding(0, dp(16), 0, dp(20));
    panel.addView(hint);
    EditText code = new EditText(this);
    code.setSingleLine();
    code.setTextColor(TvStyle.INK);
    code.setHintTextColor(TvStyle.MUTED);
    code.setHint("输入 6 位歌房号码");
    code.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
    code.setFilters(new android.text.InputFilter[] {new android.text.InputFilter.LengthFilter(6)});
    TextView error = TvStyle.text(this, "", 14, TvStyle.MUTED);
    Enter enter = own -> {
      String number = code.getText().toString().trim();
      if (!own && !number.matches("[0-9]{6}")) {
        code.setError("请输入 6 位歌房号码");
        return;
      }
      if (Boolean.TRUE.equals(panel.getTag())) return;
      panel.setTag(true);
      error.setText("正在进入歌房…");
      executor.execute(() -> {
        try {
          JSONObject selected = null;
          String saved = preferences.getString("ownRoom:" + server, "");
          if (own && !saved.isEmpty()) {
            try (RoomApi previous = new RoomApi(server, saved)) {
              selected = (JSONObject) previous.json("/api/rooms/current", null);
              selected.put("token", saved);
            } catch (Exception failure) {
              if (!RoomSession.auth(failure)) throw failure;
            }
          }
          if (selected == null) selected = (JSONObject) api.json(
              own ? "/api/rooms" : "/api/rooms/join",
              own ? new JSONObject() : RoomApi.object("code", number));
          String selectedToken = selected.getString("token");
          handler.post(() -> {
            if (stale(current)) return;
            if (own) preferences.edit().putString("ownRoom:" + server, selectedToken).apply();
            api.close();
            openRoom(new RoomApi(server, selectedToken));
          });
        } catch (Exception failure) {
          handler.post(() -> {
            if (stale(current)) return;
            panel.setTag(false);
            error.setText(RoomSession.message(failure));
          });
        }
      });
    };
    Button own = TvStyle.button(this, "进入我的独立歌房", "进入我的独立歌房", () -> enter.accept(true));
    panel.addView(own, new LinearLayout.LayoutParams(-1, dp(52)));
    panel.addView(code, new LinearLayout.LayoutParams(-1, dp(60)));
    panel.addView(TvStyle.button(this, "加入这个歌房", "加入这个歌房", () -> enter.accept(false)),
        new LinearLayout.LayoutParams(-1, dp(52)));
    panel.addView(error);
    panel.addView(TvStyle.button(this, "连接设置", "连接设置", this::settings));
    own.requestFocus();
  }

  private void openRoom(RoomApi api) {
    if (menuDialog != null) menuDialog.dismiss();
    if (passwordDialog != null) passwordDialog.dismiss();
    generation++;
    handler.removeCallbacksAndMessages(null);
    connectionApi = null;
    root.removeAllViews();
    room =
        new NativeRoom(
            this,
            api,
            new NativeRoom.Actions() {
              public void settings() {
                menu();
              }

              public void authRequired() {
                handler.post(
                    () -> {
                      preferences.edit().remove("token:" + server).apply();
                      connect(server);
                    });
              }
            });
    root.addView(room, new FrameLayout.LayoutParams(-1, -1));
    room.foreground(resumed);
    room.post(room::focusInitial);
  }

  private void pair() {
    int current = ++generation;
    RoomApi api = connectionApi;
    LinearLayout panel = new LinearLayout(this);
    panel.setOrientation(LinearLayout.VERTICAL);
    panel.setGravity(Gravity.CENTER);
    panel.setPadding(dp(24), dp(18), dp(24), dp(18));
    panel.setBackgroundColor(TvStyle.BACKGROUND);
    root.removeAllViews();
    root.addView(panel, new FrameLayout.LayoutParams(-1, -1));
    TextView title = TvStyle.text(this, "手机扫码，连接这台电视", 26, TvStyle.INK);
    panel.addView(title);
    TextView hint = TvStyle.text(this, "手机登录歌房并确认后，电视自动进入。", 15, TvStyle.MUTED);
    hint.setPadding(0, dp(10), 0, dp(12));
    panel.addView(hint);
    ImageView qr = new ImageView(this);
    qr.setContentDescription("电视连接二维码");
    panel.addView(qr, new LinearLayout.LayoutParams(dp(220), dp(220)));
    TextView code = TvStyle.text(this, "正在生成二维码…", 16, TvStyle.accent(this));
    code.setPadding(0, dp(8), 0, dp(12));
    panel.addView(code);
    LinearLayout buttons = new LinearLayout(this);
    panel.addView(buttons);
    Button refresh = TvStyle.button(this, "刷新二维码", "刷新二维码", this::pair);
    buttons.addView(refresh, new LinearLayout.LayoutParams(dp(120), dp(44)));
    Button password = TvStyle.button(this, "密码登录", "使用管理密码登录", this::password);
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(120), dp(44));
    p.leftMargin = dp(12);
    buttons.addView(password, p);
    Button change = TvStyle.button(this, "更换歌房", "更换歌房", this::settings);
    LinearLayout.LayoutParams changeParams = new LinearLayout.LayoutParams(dp(120), dp(44));
    changeParams.leftMargin = dp(12);
    buttons.addView(change, changeParams);
    // Some TV boxes advertise a normal Android UI despite using a large screen.
    if (isTelevision() || getResources().getConfiguration().screenWidthDp >= 900) {
      panel.removeAllViews();
      panel.setOrientation(LinearLayout.HORIZONTAL);
      panel.setBackgroundResource(R.drawable.encore);
      LinearLayout intro = new LinearLayout(this);
      intro.setOrientation(LinearLayout.VERTICAL);
      intro.setPadding(dp(24), 0, dp(16), 0);
      panel.addView(intro, new LinearLayout.LayoutParams(0, -2, 1));
      TextView brand = TvStyle.text(this, "好好唱   /   HOME KARAOKE", 13, TvStyle.accent(this));
      brand.setLetterSpacing(.09f);
      intro.addView(brand);
      title.setText("今晚，\n你是主唱。");
      title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
      title.setTextSize(getResources().getConfiguration().screenWidthDp >= 900 ? 44 : 32);
      title.setPadding(0, dp(18), 0, 0);
      intro.addView(title);
      hint.setText("手机扫码，核对六位连接码。\n在手机上确认，电视自动进入歌房。");
      hint.setLineSpacing(dp(5), 1);
      hint.setPadding(0, dp(14), 0, dp(26));
      intro.addView(hint);
      buttons.removeView(refresh);
      ((LinearLayout.LayoutParams) password.getLayoutParams()).leftMargin = 0;
      intro.addView(buttons);
      LinearLayout card = new LinearLayout(this);
      card.setGravity(Gravity.CENTER);
      card.setOrientation(LinearLayout.VERTICAL);
      card.setPadding(dp(12), dp(20), dp(12), dp(12));
      card.setBackground(TvStyle.surface(this, 0xca302848, 0xae16152e, 22, 0x40e0d3ff));
      int side = Math.min(252, Math.min(getResources().getConfiguration().screenWidthDp / 4,
          Math.max(148, getResources().getConfiguration().screenHeightDp - 210)));
      LinearLayout.LayoutParams frame = new LinearLayout.LayoutParams(dp(side + 60), -2);
      frame.rightMargin = dp(24);
      panel.addView(card, frame);
      TvPalette.current(this).styleQr(qr, 12, 7);
      card.addView(qr, new LinearLayout.LayoutParams(dp(side), dp(side)));
      code.setGravity(Gravity.CENTER);
      code.setTextSize(18);
      code.setTextColor(TvStyle.INK);
      code.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
      card.addView(code, new LinearLayout.LayoutParams(-1, dp(64)));
      card.addView(refresh, new LinearLayout.LayoutParams(dp(148), dp(42)));
    } else {
      title.setText("连接家庭歌房");
      hint.setText("使用 NAS 管理密码登录，也可以用另一台手机扫码确认。");
      buttons.setOrientation(LinearLayout.VERTICAL);
      for (int i = 0; i < buttons.getChildCount(); i++)
        buttons.getChildAt(i).setLayoutParams(new LinearLayout.LayoutParams(dp(220), dp(44)));
      password.post(() -> {
        if (!stale(current) && passwordDialog == null) password.performClick();
      });
    }
    refresh.requestFocus();
    executor.execute(
        () -> {
          try {
            JSONObject data =
                (JSONObject) api.json("/api/tv-pairing", RoomApi.object("origin", server, "receipts", true));
            String image = data.getString("qr");
            byte[] bytes = Base64.decode(image.substring(image.indexOf(',') + 1), Base64.DEFAULT);
            android.graphics.Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
            handler.post(
                () -> {
                  if (stale(current)) return;
                  qr.setImageBitmap(bitmap);
                  code.setText("连接码   " + data.optString("code"));
                  pollPair(api, data, current, code);
                });
          } catch (Exception error) {
            handler.post(
                () -> {
                  if (!stale(current)) code.setText(RoomSession.message(error) + "，请选择刷新二维码。");
                });
          }
        });
  }

  private void pollPair(RoomApi api, JSONObject pair, int current, TextView status) {
    if (stale(current)) return;
    executor.execute(
        () -> {
          try {
            JSONObject data =
                (JSONObject)
                    api.json(
                        "/api/tv-pairing/" + pair.optString("id") + "/check",
                        RoomApi.object("pollKey", pair.optString("pollKey")));
            handler.post(
                () -> {
                  if (stale(current)) return;
                  if (data.optString("status").equals("approved")) {
                    api.token = data.optString("token");
                    if (api.token.isEmpty()) {
                      status.setText("登录凭据无效，请刷新二维码");
                      return;
                    }
                    if (!data.optBoolean("independent"))
                      preferences.edit().putString("token:" + server, api.token).apply();
                    openRoom(api);
                    if (data.has("receipt"))
                      executor.execute(() -> acknowledge(api, pair, data));
                  } else {
                    status.setText((data.optBoolean("scanned") ? "已扫码，请确认   " : "连接码   ")
                        + pair.optString("code"));
                    handler.postDelayed(() -> pollPair(api, pair, current, status), 1000);
                  }
                });
          } catch (Exception error) {
            handler.post(
                () -> {
                  if (stale(current)) return;
                  if (error instanceof RoomApi.Failure && ((RoomApi.Failure) error).status == 410) {
                    if (passwordDialog != null && passwordDialog.isShowing()) {
                      status.setText("二维码已过期，请刷新");
                      return;
                    }
                    pair();
                    return;
                  }
                  status.setText("正在重连   " + pair.optString("code"));
                  handler.postDelayed(() -> pollPair(api, pair, current, status), 2000);
                });
          }
        });
  }

  private void acknowledge(RoomApi api, JSONObject pair, JSONObject data) {
    for (int attempt = 0; attempt < 3; attempt++) {
      try {
        api.json("/api/tv-pairing/" + pair.optString("id") + "/connected",
            RoomApi.object("receipt", data.optString("receipt")));
        return;
      } catch (Exception error) {
        if (error instanceof RoomApi.Failure && ((RoomApi.Failure) error).status < 500) return;
        if (attempt < 2) SystemClock.sleep(750);
      }
    }
  }

  private void password() {
    EditText input = new EditText(this);
    input.setSingleLine();
    input.setInputType(
        android.text.InputType.TYPE_CLASS_TEXT
            | android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD);
    input.setHint("NAS 管理密码");
    AlertDialog dialog =
        new AlertDialog.Builder(this)
            .setTitle("登录歌房")
            .setView(input)
            .setNegativeButton("取消", null)
            .setPositiveButton("登录", null)
            .create();
    passwordDialog = dialog;
    dialog.setOnDismissListener(d -> {
      if (passwordDialog == dialog) passwordDialog = null;
    });
    dialog.setOnShowListener(
        d ->
            dialog
                .getButton(AlertDialog.BUTTON_POSITIVE)
                .setOnClickListener(
                    v -> {
                      String secret = input.getText().toString();
                      if (secret.isEmpty()) {
                        input.setError("请输入密码");
                        return;
                      }
                      int current = generation;
                      dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
                      executor.execute(
                          () -> {
                            try (RoomApi login = new RoomApi(server, secret)) {
                              JSONObject result =
                                  (JSONObject) login.json("/api/login", new JSONObject());
                              handler.post(
                                  () -> {
                                    if (stale(current)) return;
                                    String token = result.optString("token");
                                    preferences.edit().putString("token:" + server, token).apply();
                                    dialog.dismiss();
                                    connect(server);
                                  });
                            } catch (Exception error) {
                              handler.post(
                                  () -> {
                                    if (stale(current)) return;
                                    input.setError(RoomSession.message(error));
                                    dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);
                                  });
                            }
                          });
                    }));
    dialog.show();
  }

  private ConnectionScreen screen(String title, String description) {
    return new ConnectionScreen(
        this,
        new ConnectionScreen.Actions() {
          public void scan() {
            discover();
          }

          public void manual() {
            settings();
          }

          public void connect(String address) {
            MainActivity.this.connect(address);
          }

          public void cancel() {
            connect(preferences.getString("server", server));
          }

          public void update() {
            updater.check();
          }
        },
        title,
        description);
  }

  private void settings() {
    reset();
    ConnectionScreen view = screen("连接你的家庭歌房", "输入 NAS 地址或 HTTPS 域名，成功后自动记住。");
    view.manual(server, !preferences.getString("server", "").isEmpty());
    root.addView(view, new FrameLayout.LayoutParams(-1, -1));
  }

  private void discover() {
    reset();
    int current = generation;
    ConnectionScreen view = screen("寻找家庭歌房", "正在寻找同一网络中的服务器，大约需要 8 秒。");
    view.searching(server);
    root.addView(view, new FrameLayout.LayoutParams(-1, -1));
    LanDiscovery search = new LanDiscovery();
    discovery = search;
    executor.execute(
        () -> {
          List<LanDiscovery.Server> found = search.search();
          handler.post(
              () -> {
                if (stale(current)) return;
                discovery = null;
                if (found.size() == 1) {
                  connect(found.get(0).address);
                  return;
                }
                root.removeAllViews();
                ConnectionScreen result =
                    screen(
                        found.isEmpty() ? "还没有找到歌房" : "找到 " + found.size() + " 个歌房",
                        found.isEmpty() ? "请确认 NAS 已启动 LAN 自动发现，也可以手动输入地址。" : "选择这台电视要连接的服务器。");
                if (found.isEmpty()) result.manual(server, !server.isEmpty());
                else result.servers(found);
                root.addView(result, new FrameLayout.LayoutParams(-1, -1));
              });
        });
  }

  private void failed(String title, String description) {
    reset();
    ConnectionScreen view = screen(title, description);
    view.failure(
        server, "Android " + Build.VERSION.RELEASE + " · 原生 TV " + BuildConfig.VERSION_NAME);
    root.addView(view, new FrameLayout.LayoutParams(-1, -1));
  }

  private void menu() {
    if (menuDialog != null && menuDialog.isShowing()) return;
    TvSettings panel = new TvSettings(this, room == null ? "好好唱" : room.roomName(), () -> {
      if (room != null) room.applyPalette();
    });
    menuDialog = panel;
    if (room != null) {
      panel.item(TvSettings.Section.PLAYBACK, "播放信息", "查看音轨、画面和播放状态", room::diagnostics);
      panel.item(TvSettings.Section.PLAYBACK, "重试当前播放", "从当前位置重新载入歌曲", room::retry);
      panel.item(TvSettings.Section.ROOM, "独立歌房", "进入我的歌房，或输入号码加入", () -> {
        reset();
        connectionApi = new RoomApi(server, preferences.getString("token:" + server, ""));
        chooseRoom(connectionApi);
      });
      panel.item(TvSettings.Section.ROOM, "返回家庭默认歌房", "连接家庭共用的歌单", () -> connect(server));
      panel.item(TvSettings.Section.ROOM, "退出歌房登录", "下次进入需要重新登录", () -> {
        preferences.edit().remove("token:" + server).apply();
        connect(server);
      });
    }
    panel.item(TvSettings.Section.DEVICE, "连接设置", "修改歌房服务器地址", this::settings);
    panel.item(TvSettings.Section.DEVICE, "重新自动发现", "搜索同一网络中的歌房", this::discover);
    panel.item(TvSettings.Section.DEVICE, "检查更新", "GitHub  ·  当前版本 " + BuildConfig.VERSION_NAME, updater::check);
    panel.setOnDismissListener(d -> {
      if (menuDialog == panel) menuDialog = null;
      if (!destroyed) immersive();
    });
    panel.show();
  }

  @Override
  public boolean dispatchKeyEvent(KeyEvent event) {
    if (BuildConfig.DEBUG && Build.VERSION.SDK_INT >= 30 && room != null && getDisplay() != null
        && getDisplay().getDisplayId() != android.view.Display.DEFAULT_DISPLAY
        && event.getKeyCode() == KeyEvent.KEYCODE_0) {
      if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) handleBack();
      return true;
    }
    if (event.getAction() == KeyEvent.ACTION_DOWN && event.getKeyCode() == KeyEvent.KEYCODE_MENU) {
      if (event.getRepeatCount() == 0) menu();
      return true;
    }
    return super.dispatchKeyEvent(event);
  }

  @Override
  public void onBackPressed() {
    handleBack();
  }

  private void handleBack() {
    if (room != null && room.back()) {
      exitPressedAt = 0;
      return;
    }
    long now = SystemClock.elapsedRealtime();
    if (exitPressedAt != 0 && now - exitPressedAt < 2500) {
      finish();
      return;
    }
    exitPressedAt = now;
    Toast.makeText(this, "再按一次返回退出好好唱", Toast.LENGTH_SHORT).show();
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    setIntent(intent);
    setRequestedOrientation(CarLinkLaunch.orientation(intent, isTelevision()));
  }

  @Override
  protected void onResume() {
    super.onResume();
    resumed = true;
    immersive();
    if (room != null) room.foreground(true);
    updater.resume();
  }

  @Override
  protected void onPause() {
    resumed = false;
    if (room != null) room.foreground(false);
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    destroyed = true;
    updater.destroy();
    reset();
    executor.shutdownNow();

    super.onDestroy();
  }

  private int dp(float n) {
    return TvStyle.dp(this, n);
  }
}
