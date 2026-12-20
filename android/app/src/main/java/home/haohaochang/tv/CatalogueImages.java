package home.haohaochang.tv;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.BitmapDrawable;
import android.media.ThumbnailUtils;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.LruCache;
import android.widget.ImageView;
import java.io.IOException;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** One request per versioned thumbnail, with only bound grid cells waiting for work. */
final class CatalogueImages implements AutoCloseable {
  private static final int WORKERS = 2;
  private final ExecutorService workers = Executors.newFixedThreadPool(WORKERS);
  private final Handler main = new Handler(Looper.getMainLooper());
  private final RoomApi api;
  private final LruCache<String, Bitmap> cache;
  private final LruCache<String, Long> retryAfter = new LruCache<>(256);
  private final LinkedHashMap<String, Request> requests = new LinkedHashMap<>();
  private int running;
  private boolean scheduled, closed;

  private static final class Request {
    final String path;
    final int artistWidth;
    final Set<ImageView> targets = new HashSet<>();
    boolean started, retried;

    Request(String path, int artistWidth) {
      this.path = path;
      this.artistWidth = artistWidth;
    }
  }

  CatalogueImages(RoomApi api, LruCache<String, Bitmap> cache) {
    this.api = api;
    this.cache = cache;
  }

  void bind(ImageView image, String path, int artistWidth, Runnable placeholder) {
    if (closed) return;
    boolean same = path.equals(image.getTag());
    if (!same) {
      detach(image);
      image.setTag(path);
    }
    if (path.isEmpty()) {
      placeholder.run();
      return;
    }
    // A 4K grid can hold more photos than the LRU. Its attached bitmaps are still valid.
    if (same && image.getDrawable() instanceof BitmapDrawable) return;
    Bitmap bitmap = cache.get(path);
    if (bitmap != null) {
      show(image, bitmap);
      return;
    }
    if (!same) placeholder.run();
    Long until = retryAfter.get(path);
    if (until != null && SystemClock.uptimeMillis() < until) return;
    Request request = requests.get(path);
    if (request == null) {
      request = new Request(path, artistWidth);
      requests.put(path, request);
    }
    request.targets.add(image);
    // GridView also binds scrap for measurement. Let that pass finish before fetching.
    if (!scheduled && running < WORKERS) {
      scheduled = true;
      main.post(this::pump);
    }
  }

  void detach(ImageView image) {
    Request request = requests.get(image.getTag());
    if (request == null) return;
    request.targets.remove(image);
    if (request.targets.isEmpty() && !request.started) requests.remove(request.path);
  }

  private void pump() {
    scheduled = false;
    if (closed) return;
    for (Request request : requests.values()) {
      if (running >= WORKERS) return;
      if (request.started) continue;
      request.started = true;
      running++;
      workers.execute(() -> fetch(request));
    }
  }

  private void fetch(Request request) {
    try {
      byte[] bytes = api.bytes(request.path, "GET", null, 8 * 1024 * 1024);
      Bitmap bitmap = decode(bytes, request.artistWidth);
      main.post(() -> done(request, bitmap, false));
    } catch (Exception error) {
      int status = error instanceof RoomApi.Failure ? ((RoomApi.Failure) error).status : 0;
      boolean retry = error instanceof IOException || status == 408 || status == 429 || status >= 500;
      main.post(() -> done(request, null, retry));
    }
  }

  private void done(Request request, Bitmap bitmap, boolean retry) {
    if (closed) return;
    running--;
    if (retry && !request.retried && !request.targets.isEmpty()) {
      request.retried = true;
      main.postDelayed(() -> {
        if (request.targets.isEmpty()) requests.remove(request.path);
        else request.started = false;
        pump();
      }, 750);
    } else {
      requests.remove(request.path);
      if (bitmap != null) {
        cache.put(request.path, bitmap);
        retryAfter.remove(request.path);
        for (ImageView target : request.targets) {
          if (request.path.equals(target.getTag())) show(target, bitmap);
        }
      } else if (!request.targets.isEmpty()) {
        // A missing or invalid photo must not be requested on every layout pass.
        retryAfter.put(request.path, SystemClock.uptimeMillis() + 30_000);
      }
    }
    pump();
  }

  private static void show(ImageView image, Bitmap bitmap) {
    image.setScaleType(ImageView.ScaleType.CENTER_CROP);
    image.setImageBitmap(bitmap);
  }

  private static Bitmap decode(byte[] bytes, int artistWidth) {
    BitmapFactory.Options options = new BitmapFactory.Options();
    options.inJustDecodeBounds = true;
    BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
    if (options.outWidth <= 0 || options.outHeight <= 0) return null;
    options.inJustDecodeBounds = false;
    options.inSampleSize = 1;
    int width = Math.max(240, Math.min(512, artistWidth));
    int limit = artistWidth > 0 ? 1024 : 512;
    while (Math.max(options.outWidth, options.outHeight) / options.inSampleSize > limit
        || (artistWidth > 0 && options.outWidth / options.inSampleSize >= width * 2
            && options.outHeight / options.inSampleSize >= width * 4 / 3)) {
      options.inSampleSize *= 2;
    }
    Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
    if (bitmap == null || artistWidth == 0) return bitmap;
    // Artist cards always use 3:2 CENTER_CROP. Don't retain the invisible portrait area.
    width = Math.min(width, Math.min(bitmap.getWidth(), bitmap.getHeight() * 3 / 2));
    return ThumbnailUtils.extractThumbnail(
        bitmap, width, Math.max(1, width * 2 / 3), ThumbnailUtils.OPTIONS_RECYCLE_INPUT);
  }

  @Override
  public void close() {
    closed = true;
    main.removeCallbacksAndMessages(null);
    requests.clear();
    workers.shutdownNow();
    cache.evictAll();
  }
}
