package home.haohaochang.tv;

import android.content.Context;
import android.graphics.Color;
import android.graphics.ColorMatrixColorFilter;
import android.widget.ImageView;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** SunnyUI swatches shared with the browser player. Preferences belong to this device. */
final class TvPalette {
  private static List<TvPalette> palettes;
  private static final String DEFAULT = "violet", KEY = "tvPalette";
  final String id, name;
  final int[] swatches;
  final int accent, secondary, detail, primary, end, qrInk;

  private TvPalette(JSONObject row) throws JSONException {
    id = row.getString("id");
    name = row.getString("name");
    JSONArray dark = row.getJSONArray("dark"), light = row.getJSONArray("light");
    swatches = new int[dark.length()];
    for (int i = 0; i < swatches.length; i++)
      swatches[i] = Color.parseColor(dark.getString(i));
    accent = swatches[0];
    secondary = swatches[1 % swatches.length];
    detail = swatches[2 % swatches.length];
    primary = Color.parseColor(light.getString(0));
    end = mix(Color.parseColor(light.getString(1 % light.length())), Color.BLACK, .18f);
    // Keep the modules dark even for amber and pastel palettes on a bright TV.
    qrInk = mix(primary, Color.BLACK, .38f);
  }

  static int mix(int from, int to, float amount) {
    return Color.rgb(
        Math.round(Color.red(from) * (1 - amount) + Color.red(to) * amount),
        Math.round(Color.green(from) * (1 - amount) + Color.green(to) * amount),
        Math.round(Color.blue(from) * (1 - amount) + Color.blue(to) * amount));
  }

  static synchronized List<TvPalette> all(Context context) {
    if (palettes != null) return palettes;
    try (BufferedReader reader = new BufferedReader(new InputStreamReader(
        context.getResources().openRawResource(R.raw.tv_palettes), "UTF-8"))) {
      StringBuilder source = new StringBuilder();
      String line;
      while ((line = reader.readLine()) != null) source.append(line);
      JSONArray rows = new JSONArray(source.toString());
      ArrayList<TvPalette> result = new ArrayList<>();
      for (int i = 0; i < rows.length(); i++) result.add(new TvPalette(rows.getJSONObject(i)));
      palettes = Collections.unmodifiableList(result);
      return palettes;
    } catch (IOException | JSONException error) {
      throw new IllegalStateException("Invalid TV palette resource", error);
    }
  }

  static TvPalette current(Context c) {
    String id = c.getSharedPreferences("native-room", Context.MODE_PRIVATE).getString(KEY, DEFAULT);
    TvPalette fallback = all(c).get(0);
    for (TvPalette p : all(c)) {
      if (p.id.equals(id)) return p;
      if (p.id.equals(DEFAULT)) fallback = p;
    }
    return fallback;
  }

  void save(Context c) {
    c.getSharedPreferences("native-room", Context.MODE_PRIVATE).edit().putString(KEY, id).apply();
  }

  void styleQr(ImageView view, int radius, int padding) {
    Context c = view.getContext();
    int inset = TvStyle.dp(c, padding);
    view.setBackground(TvStyle.shape(c, Color.WHITE, radius));
    view.setClipToOutline(true);
    view.setPadding(inset, inset, inset, inset);
    // Map black to the accent ink and white to white. Preserve the original QR and quiet zone.
    float r = Color.red(qrInk), g = Color.green(qrInk), b = Color.blue(qrInk);
    view.setColorFilter(new ColorMatrixColorFilter(new float[] {
        1-r/255, 0, 0, 0, r, 0, 1-g/255, 0, 0, g, 0, 0, 1-b/255, 0, b, 0, 0, 0, 1, 0
    }));
  }
}
