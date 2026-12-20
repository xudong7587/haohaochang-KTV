package home.haohaochang.tv;

import android.app.Activity;
import android.app.Dialog;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.LinearLayout.LayoutParams;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.ArrayList;
import java.util.List;

/** One TV surface, with a persistent category rail and a keyboard-navigable detail pane. */
final class TvSettings extends Dialog {
  enum Section {
    COLORS("主题配色", "palette"), PLAYBACK("播放", "play"), ROOM("歌房", "users"), DEVICE("设备", "settings");
    final String title, icon;
    Section(String title, String icon) { this.title = title; this.icon = icon; }
  }

  private final Activity activity;
  private final Runnable changed;
  private final boolean narrow;
  private final LinearLayout rail, pane, body;
  private final ScrollView scroll;
  private final TextView heading, preview;
  private final Button[] tabs = new Button[Section.values().length];
  private final List<Choice> choices = new ArrayList<>();
  private final List<Runnable> items = new ArrayList<>();
  private final Button close;
  private Section current;
  private View first;
  private TvPalette saved;

  TvSettings(Activity activity, String roomName, Runnable changed) {
    super(activity, android.R.style.Theme_Material_Dialog_NoActionBar);
    this.activity = activity;
    this.changed = changed;
    saved = TvPalette.current(activity);
    narrow = activity.getResources().getConfiguration().screenWidthDp < 700;
    Window window = getWindow();
    window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
    window.setDimAmount(.62f);
    window.getDecorView().setSystemUiVisibility(activity.getWindow().getDecorView().getSystemUiVisibility());
    setCanceledOnTouchOutside(true);
    LinearLayout surface = stack(narrow);
    surface.setBackground(TvStyle.surface(activity, 0xff1c1f28, 0xff12141b, 20, 0x26ffffff));
    surface.setClipToOutline(true);
    surface.setPadding(dp(1), dp(1), dp(1), dp(1));
    setContentView(surface);
    rail = stack(!narrow);
    rail.setGravity(Gravity.CENTER_VERTICAL);
    int gap = dp(narrow ? 5 : 14);
    rail.setPadding(gap, gap, gap, gap);
    surface.addView(rail, narrow ? new LayoutParams(-1, dp(56)) : new LayoutParams(dp(172), -1));
    if (!narrow) {
      TextView label = text("设置", 23, TvStyle.INK);
      label.setPadding(dp(12), dp(6), 0, 0);
      rail.addView(label, new LayoutParams(-1, dp(46)));
      TextView name = text(roomName, 12, TvStyle.MUTED);
      name.setPadding(dp(12), 0, 0, dp(13));
      rail.addView(name, new LayoutParams(-1, dp(38)));
    }
    for (Section section : Section.values()) {
      Button tab = TvStyle.button(activity, section.title, section.title, () -> {
        select(section);
        focusContent();
      });
      tabs[section.ordinal()] = tab;
      tab.setTextSize(narrow ? 12 : 14);
      tab.setGravity(narrow ? Gravity.CENTER : Gravity.START | Gravity.CENTER_VERTICAL);
      tab.setSingleLine();
      tab.setOnFocusChangeListener((v, focused) -> { if (focused) select(section); });
      LayoutParams params = narrow ? new LayoutParams(0, -1, 1) : new LayoutParams(-1, dp(40));
      if (!narrow) params.bottomMargin = dp(5);
      rail.addView(tab, params);
    }
    if (!narrow) rail.addView(new View(activity), new LayoutParams(-1, 0, 1));
    close = TvStyle.button(activity, narrow ? "×" : "关闭设置", "关闭设置", this::dismiss);
    close.setTextSize(narrow ? 18 : 12);
    rail.addView(close, new LayoutParams(narrow ? dp(40) : -1, dp(38)));
    pane = stack(true);
    int inset = dp(narrow ? 14 : 26);
    pane.setPadding(inset, dp(narrow ? 6 : 14), inset, dp(12));
    surface.addView(pane, narrow ? new LayoutParams(-1, 0, 1) : new LayoutParams(0, -1, 1));
    LinearLayout header = stack(false);
    heading = text("", 19, TvStyle.INK);
    preview = text("", 12, saved.accent);
    header.addView(heading, new LayoutParams(0, -1, 1));
    header.addView(preview, new LayoutParams(-2, -1));
    pane.addView(header, new LayoutParams(-1, dp(44)));
    scroll = new ScrollView(activity);
    scroll.setVerticalScrollBarEnabled(false);
    scroll.setFocusable(false);
    body = stack(true);
    scroll.addView(body);
    pane.addView(scroll, new LayoutParams(-1, 0, 1));
    styleRail();
    select(Section.COLORS);
    setOnShowListener(d -> {
      window.setLayout(Math.min(dp(764), activity.getResources().getDisplayMetrics().widthPixels - dp(24)),
          Math.min(dp(narrow ? 650 : 426), activity.getResources().getDisplayMetrics().heightPixels - dp(24)));
      focusContent();
    });
  }

  private int dp(float n) { return TvStyle.dp(activity, n); }

  private LinearLayout stack(boolean vertical) {
    LinearLayout v = new LinearLayout(activity);
    v.setOrientation(vertical ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
    return v;
  }

  private TextView text(String value, int size, int ink) {
    TextView v = TvStyle.text(activity, value, size, ink);
    v.setSingleLine();
    v.setEllipsize(TextUtils.TruncateAt.END);
    v.setGravity(Gravity.CENTER_VERTICAL);
    return v;
  }

  private void styleRail() {
    rail.setBackgroundColor(TvPalette.mix(0xff111218, saved.accent, .04f));
    for (Section section : Section.values()) {
      Button tab = tabs[section.ordinal()];
      tab.setBackground(TvStyle.navigation(activity));
      tab.setTextColor(TvStyle.navigationInk(activity));
      if (!narrow) TvStyle.icon(tab, section.icon);
      int inset = dp(narrow ? 1 : 12);
      tab.setPadding(inset, 0, inset, 0);
    }
    TvStyle.subtle(close);
    close.setTextColor(TvStyle.MUTED);
  }

  private void focusContent() {
    if (first != null) first.requestFocusFromTouch();
  }

  private void select(Section section) {
    if (current == section) {
      if (section == Section.COLORS) preview(saved);
      return;
    }
    current = section;
    first = null;
    body.removeAllViews();
    choices.clear();
    scroll.scrollTo(0, 0);
    for (Button tab : tabs) tab.setSelected(tab == tabs[section.ordinal()]);
    heading.setText(section.title);
    preview.setText(section == Section.DEVICE ? "好好唱   " + BuildConfig.VERSION_NAME : "");
    if (section == Section.COLORS) {
      colors(false, "单色", narrow ? 2 : 5);
      colors(true, "多色", narrow ? 2 : 4);
      body.addView(text(narrow ? "点选配色，自动保存到本机" : "方向键预览，按确认应用到这台设备", 11, TvStyle.MUTED),
          new LayoutParams(-1, dp(28)));
    } else {
      for (Runnable item : items) item.run();
      if (first == null)
        body.addView(text("进入歌房后可查看播放设置", 13, TvStyle.MUTED));
    }
    preview(saved);
  }

  private void colors(boolean multi, String caption, int columns) {
    body.addView(text(caption, 12, TvStyle.MUTED), new LayoutParams(-1, dp(30)));
    LinearLayout row = null;
    int index = 0;
    for (TvPalette palette : TvPalette.all(activity)) {
      if ((palette.swatches.length > 1) != multi) continue;
      if (index % columns == 0) {
        row = stack(false);
        body.addView(row, new LayoutParams(-1, dp(narrow ? 51 : 44)));
      }
      Choice choice = new Choice(palette);
      choices.add(choice);
      LayoutParams params = new LayoutParams(0, dp(narrow ? 45 : 38), 1);
      if (index % columns != 0) params.leftMargin = dp(6);
      row.addView(choice, params);
      if (saved == palette) first = choice;
      index++;
    }
  }

  private void preview(TvPalette p) {
    pane.setBackground(TvStyle.surface(activity, TvPalette.mix(0xff15171e, p.accent, .08f),
        TvPalette.mix(0xff11141a, p.secondary, .022f), 0, 0));
    preview.setTextColor(p.accent);
    if (current == Section.COLORS)
      preview.setText((saved == p ? "已选   " : "预览   ") + p.name);
  }

  private final class Choice extends TextView {
    final TvPalette palette;
    final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

    Choice(TvPalette p) {
      super(TvSettings.this.activity);
      palette = p;
      setText(p.name);
      setContentDescription(p.name);
      setGravity(Gravity.CENTER_VERTICAL);
      setTextSize(12);
      setTextColor(TvStyle.INK);
      setSingleLine();
      setFocusable(true);
      boolean multi = p.swatches.length > 1;
      setPadding(dp(multi ? 42 : 32), 0, dp(15), 0);
      GradientDrawable focus = TvStyle.shape(activity, TvPalette.mix(TvStyle.PANEL, p.accent, .26f), 9);
      focus.setStroke(dp(2), TvPalette.mix(p.accent, Color.WHITE, .5f));
      StateListDrawable states = new StateListDrawable();
      states.addState(new int[] {android.R.attr.state_focused}, focus);
      states.addState(new int[] {android.R.attr.state_pressed}, focus);
      states.addState(new int[] {android.R.attr.state_selected},
          TvStyle.surface(activity, TvPalette.mix(TvStyle.PANEL, p.accent, .18f),
              TvPalette.mix(TvStyle.PANEL, p.secondary, .10f), 9, p.accent));
      states.addState(new int[] {}, TvStyle.shape(activity, 0x0cffffff, 9));
      setBackground(states);
      setSelected(p == saved);
      setOnFocusChangeListener((v, focused) -> { if (focused) preview(p); });
      setOnClickListener(v -> {
        if (saved != p) {
          p.save(activity);
          saved = p;
          first = this;
          for (Choice choice : choices) choice.setSelected(choice == this);
          styleRail();
          changed.run();
        }
        preview(p);
      });
    }

    @Override protected void onDraw(Canvas canvas) {
      super.onDraw(canvas);
      int y = getHeight() / 2;
      for (int i = 0; i < palette.swatches.length; i++) {
        paint.setColor(palette.swatches[i]);
        canvas.drawCircle(dp(17 + i * 7), y, dp(palette.swatches.length > 1 ? 6 : 7), paint);
      }
      if (isSelected()) {
        paint.setColor(palette.accent);
        paint.setStrokeWidth(dp(1.6f));
        paint.setStrokeCap(Paint.Cap.ROUND);
        float x = getWidth() - dp(13);
        canvas.drawLine(x-dp(3), y, x, y+dp(3), paint);
        canvas.drawLine(x, y+dp(3), x+dp(5), y-dp(3), paint);
      }
    }
  }

  void item(Section section, String title, String subtitle, Runnable action) {
    items.add(() -> {
      if (current != section) return;
      LinearLayout row = stack(false);
      row.setGravity(Gravity.CENTER_VERTICAL);
      row.setFocusable(true);
      row.setContentDescription(title);
      row.setBackground(TvStyle.navigation(activity));
      row.setPadding(dp(14), 0, dp(14), 0);
      LinearLayout words = stack(true);
      words.setGravity(Gravity.CENTER_VERTICAL);
      words.addView(text(title, 14, TvStyle.INK), new LayoutParams(-1, dp(25)));
      words.addView(text(subtitle, 11, TvStyle.MUTED), new LayoutParams(-1, dp(20)));
      row.addView(words, new LayoutParams(0, -1, 1));
      row.addView(text("›", 21, TvStyle.MUTED));
      row.setOnClickListener(v -> {
        dismiss();
        action.run();
      });
      body.addView(row, new LayoutParams(-1, dp(66)));
      if (first == null) first = row;
    });
  }

  @Override public boolean dispatchKeyEvent(KeyEvent event) {
    if (event.getAction() == KeyEvent.ACTION_DOWN) {
      int key = event.getKeyCode();
      if (key == KeyEvent.KEYCODE_MENU) {
        dismiss();
        return true;
      }
      if (rail.hasFocus() && !close.hasFocus()
          && key == (narrow ? KeyEvent.KEYCODE_DPAD_DOWN : KeyEvent.KEYCODE_DPAD_RIGHT)) {
        focusContent();
        return true;
      }
    }
    return super.dispatchKeyEvent(event);
  }
}
