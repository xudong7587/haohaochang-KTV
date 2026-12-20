package home.haohaochang.tv;

import static org.junit.Assert.*;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.BitmapDrawable;
import android.os.Looper;
import android.util.LruCache;
import android.view.View;
import android.view.ViewGroup;
import android.widget.GridView;
import android.widget.ImageView;
import java.io.ByteArrayOutputStream;
import java.lang.reflect.Field;
import java.time.Duration;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.BooleanSupplier;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 28, qualifiers = "w1280dp-h720dp-land-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class CatalogueImagesTest {
  private Activity activity;

  @Before
  public void setup() {
    activity = Robolectric.buildActivity(Activity.class).setup().get();
  }

  @After
  public void cleanup() {
    activity.finish();
  }

  private static byte[] photo(int color) {
    Bitmap bitmap = Bitmap.createBitmap(420, 560, Bitmap.Config.ARGB_8888);
    bitmap.eraseColor(color);
    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes);
    return bytes.toByteArray();
  }

  private static void await(BooleanSupplier condition) throws Exception {
    for (int i = 0; i < 400; i++) {
      Shadows.shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(25));
      if (condition.getAsBoolean()) return;
      Thread.sleep(10);
    }
    fail("Thumbnail load did not settle");
  }

  @Test
  public void largeArtistGridLoadsEveryPhotoAndRebindDoesNotFlashEvictedImages() throws Exception {
    JSONArray rows = new JSONArray();
    for (int i = 0; i < 48; i++) {
      rows.put(RoomApi.object("artist", "歌手" + i, "id", i, "hasPhoto", true, "photoVersion", "v1"));
    }
    byte[] payload = photo(Color.CYAN);
    AtomicInteger reads = new AtomicInteger();
    try (LocalNas server = new LocalNas((path, headers, body) -> {
      if (path.startsWith("/api/artists?")) return new LocalNas.Reply(200, rows.toString());
      reads.incrementAndGet();
      return new LocalNas.Reply(200, payload);
    });
        RoomSession session = new RoomSession(new RoomApi(server.origin(), "fixture"), new RoomSession.Listener() {
          public void state(JSONObject state) {}
          public void media(String entry, JSONObject resources, boolean legacy) {}
          public void lyrics(String entry, LyricsTimeline lyrics, JSONObject style, double offset) {}
          public void permission(boolean allowed) {}
          public void error(String message, boolean auth) { fail(message); }
        });
        NativeCatalogue catalogue = new NativeCatalogue(activity, session)) {
      Field field = NativeCatalogue.class.getDeclaredField("grid");
      field.setAccessible(true);
      GridView grid = (GridView) field.get(catalogue);
      catalogue.show("artists");
      await(() -> grid.getCount() == rows.length());
      catalogue.measure(
          View.MeasureSpec.makeMeasureSpec(3840, View.MeasureSpec.EXACTLY),
          View.MeasureSpec.makeMeasureSpec(2160, View.MeasureSpec.EXACTLY));
      catalogue.layout(0, 0, 3840, 2160);
      assertEquals(rows.length(), grid.getChildCount());
      ImageView[] targets = new ImageView[rows.length()];
      for (int i = 0; i < targets.length; i++) {
        ViewGroup card = (ViewGroup) grid.getChildAt(i);
        targets[i] = (ImageView) card.getChildAt(0);
        // A second layout may arrive while the previous download is pending.
        grid.getAdapter().getView(i, card, grid);
      }
      await(() -> {
        for (ImageView target : targets)
          if (!(target.getDrawable() instanceof BitmapDrawable)) return false;
        return true;
      });
      assertEquals(rows.length(), reads.get());
      Field cache = NativeCatalogue.class.getDeclaredField("cache");
      cache.setAccessible(true);
      ((LruCache<?, ?>) cache.get(catalogue)).evictAll();
      for (int i = 0; i < targets.length; i++) {
        BitmapDrawable drawable = (BitmapDrawable) targets[i].getDrawable();
        assertTrue(drawable.getBitmap().getHeight() <= drawable.getBitmap().getWidth() * 2 / 3);
        grid.getAdapter().getView(i, grid.getChildAt(i), grid);
        assertSame("A visible photo survives cache eviction", drawable, targets[i].getDrawable());
      }
      Shadows.shadowOf(Looper.getMainLooper()).idle();
      assertEquals(rows.length(), reads.get());
    }
  }

  @Test
  public void recycledCardsRejectLateImagesAndRetryOnlyTransientFailures() throws Exception {
    byte[] oldPhoto = photo(Color.RED), newPhoto = photo(Color.BLUE);
    CountDownLatch release = new CountDownLatch(1);
    AtomicInteger oldReads = new AtomicInteger(), newReads = new AtomicInteger(), absent = new AtomicInteger();
    try (LocalNas server = new LocalNas((path, headers, body) -> {
      if (path.equals("/old")) {
        oldReads.incrementAndGet();
        release.await(3, TimeUnit.SECONDS);
        return new LocalNas.Reply(200, oldPhoto);
      }
      if (path.equals("/missing")) {
        absent.incrementAndGet();
        return new LocalNas.Reply(404, "{}");
      }
      if (newReads.incrementAndGet() == 1) return new LocalNas.Reply(503, "{}");
      return new LocalNas.Reply(200, newPhoto);
    });
        RoomApi api = new RoomApi(server.origin(), "fixture");
        CatalogueImages images = new CatalogueImages(api, new LruCache<>(2))) {
      ImageView a = new ImageView(activity), b = new ImageView(activity), c = new ImageView(activity);
      images.bind(a, "/old", 320, () -> {});
      await(() -> oldReads.get() == 1);
      images.bind(b, "/old", 320, () -> {});
      images.bind(a, "/new", 320, () -> {});
      for (int i = 0; i < 20; i++) images.bind(c, "/skipped" + i, 320, () -> {});
      images.detach(c);
      images.bind(c, "/missing", 320, () -> {});
      await(() -> a.getDrawable() instanceof BitmapDrawable);
      release.countDown();
      await(() -> b.getDrawable() instanceof BitmapDrawable);
      for (int i = 0; i < 10; i++) images.bind(c, "/missing", 320, () -> {});
      Shadows.shadowOf(Looper.getMainLooper()).idle();
      assertEquals(Color.BLUE, ((BitmapDrawable) a.getDrawable()).getBitmap().getPixel(0, 0));
      assertEquals(Color.RED, ((BitmapDrawable) b.getDrawable()).getBitmap().getPixel(0, 0));
      assertEquals(1, oldReads.get());
      assertEquals(2, newReads.get());
      assertEquals(1, absent.get());
    } finally {
      release.countDown();
    }
  }
}
