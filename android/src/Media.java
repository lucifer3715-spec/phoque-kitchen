package cn.ameibao.kitchen;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Process;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient.FileChooserParams;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Android document pickers and temporary, read-once order screenshots. */
final class Media {
    private static final int PICK = 4201, SAVE = 4202;
    private static final int CAMERA_GRANTS =
            Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private static final int MAX_IMAGES = 5, MAX_BYTES = 30 * 1024 * 1024;
    private final Activity activity;
    private final WebView web;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private ValueCallback<Uri[]> picker;
    private File capture;
    private String backup;
    private volatile boolean destroyed;

    Media(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        // Leftovers from a previous process killed while the camera was open.
        clearCameraFiles();
    }

    private void message(String text) {
        activity.runOnUiThread(() -> {
            if (!destroyed) Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
        });
    }

    private void clearCameraFiles() {
        File[] files = CameraProvider.directory(activity).listFiles();
        if (files != null) for (File file : files) file.delete();
    }

    private Intent cameraIntent() throws IOException {
        capture = CameraProvider.create(activity);
        Uri output = CameraProvider.uri(capture);
        Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .addFlags(CAMERA_GRANTS).putExtra(MediaStore.EXTRA_OUTPUT, output);
        intent.setClipData(ClipData.newRawUri("photo", output));
        return intent;
    }

    boolean choose(ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (picker != null) {
            callback.onReceiveValue(null);
            return true;
        }
        picker = callback;
        boolean json = false;
        for (String type : params.getAcceptTypes()) {
            if (type != null && type.contains("json")) json = true;
        }
        boolean multiple = !json && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
        try {
            Intent intent;
            if (!json && params.isCaptureEnabled()) {
                intent = cameraIntent();
            } else {
                intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(json ? "*/*" : "image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
                if (json) {
                    // A number of Android file managers label JSON backups as text or binary.
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "application/json", "text/json", "text/plain", "application/octet-stream"});
                } else if (!multiple) {
                    intent = Intent.createChooser(intent, "选择成品照")
                            .putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{cameraIntent()});
                }
            }
            activity.startActivityForResult(intent, PICK);
        } catch (IOException | RuntimeException error) {
            finishPicker(null);
            message("无法打开相机或文件选择器，请检查手机上的可用应用");
        }
        return true;
    }

    private void finishPicker(Uri[] files) {
        if (capture != null) {
            activity.revokeUriPermission(CameraProvider.uri(capture), CAMERA_GRANTS);
            if (files == null || !CameraProvider.uri(capture).equals(files[0])) capture.delete();
            capture = null;
        }
        ValueCallback<Uri[]> callback = picker;
        picker = null;
        if (callback != null) callback.onReceiveValue(files);
    }

    private static boolean external(Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme())) return false;
        String authority = uri.getAuthority();
        return authority != null && !authority.isEmpty() &&
                !CameraProvider.AUTHORITY.equalsIgnoreCase(authority.substring(authority.lastIndexOf('@') + 1));
    }

    private static List<Uri> extract(Intent intent) {
        ArrayList<Uri> uris = new ArrayList<>();
        ClipData clip = intent.getClipData();
        if (clip != null && clip.getItemCount() > 0) {
            if (clip.getItemCount() > MAX_IMAGES) throw new IllegalArgumentException();
            for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (list != null) uris.addAll(list);
        } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
            uris.add(intent.getParcelableExtra(Intent.EXTRA_STREAM));
        } else {
            uris.add(intent.getData());
        }
        if (uris.isEmpty() || uris.size() > MAX_IMAGES) throw new IllegalArgumentException();
        for (Uri uri : uris) if (!external(uri)) throw new IllegalArgumentException();
        return uris;
    }

    void result(int requestCode, int resultCode, Intent data) {
        if (requestCode == PICK && picker != null) {
            Uri[] files = null;
            try {
                if (resultCode == Activity.RESULT_OK) {
                    if (capture != null && capture.length() > 0) {
                        if (capture.length() > MAX_BYTES) message("请选择 30 MB 以内的图片");
                        else files = new Uri[]{CameraProvider.uri(capture)};
                    } else if (data != null) {
                        files = extract(data).toArray(new Uri[0]);
                    }
                }
            } catch (RuntimeException error) {
                message("文件不可用，或一次选择超过 5 张图片");
            } finally {
                finishPicker(files);
            }
        } else if (requestCode == SAVE) {
            String json = backup;
            backup = null;
            if (resultCode != Activity.RESULT_OK) return;
            Uri destination = data == null ? null : data.getData();
            if (json == null || !external(destination)) {
                message("未能保存备份，请重新导出");
                return;
            }
            io.execute(() -> {
                try {
                    OutputStream out = activity.getContentResolver().openOutputStream(destination, "wt");
                    if (out == null) throw new IOException();
                    try (OutputStreamWriter writer = new OutputStreamWriter(out, StandardCharsets.UTF_8)) {
                        writer.write(json);
                    }
                    message("备份已保存");
                } catch (IOException | RuntimeException error) {
                    message("写入备份失败，请检查剩余空间或换一个保存位置");
                }
            });
        }
    }

    void exportBackup(String filename, String jsonText) {
        if (backup != null || jsonText == null) return;
        backup = jsonText;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/json").putExtra(Intent.EXTRA_TITLE, filename)
                .putExtra(Intent.EXTRA_LOCAL_ONLY, true);
        try {
            activity.startActivityForResult(intent, SAVE);
        } catch (RuntimeException error) {
            backup = null;
            message("无法打开手机的文件保存窗口");
        }
    }

    private static final class Image {
        final Uri uri;
        final String type;
        Image(Uri uri, String type) {
            this.uri = uri;
            this.type = type;
        }
    }

    private final Map<String, Image> incoming = new LinkedHashMap<>();
    private JSONArray pending = new JSONArray();

    private long size(Uri uri) {
        try (Cursor c = activity.getContentResolver().query(uri, new String[]{OpenableColumns.SIZE},
                null, null, null)) {
            if (c != null && c.moveToFirst()) return Math.max(0, c.getLong(0));
        } catch (RuntimeException ignored) {
            // A streaming provider may not know the length. The stream itself is bounded too.
        }
        return 0;
    }

    void receive(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0 ||
                !(Intent.ACTION_SEND.equals(intent.getAction()) ||
                        Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()))) return;
        List<Uri> uris;
        try {
            uris = extract(intent);
        } catch (RuntimeException error) {
            message("请从相册分享图片，每次最多 5 张");
            return;
        }
        io.execute(() -> {
            Map<String, Image> images = new LinkedHashMap<>();
            JSONArray metadata = new JSONArray();
            try {
                for (Uri uri : uris) {
                    if (activity.checkUriPermission(uri, Process.myPid(), Process.myUid(),
                            Intent.FLAG_GRANT_READ_URI_PERMISSION) != PackageManager.PERMISSION_GRANTED) {
                        throw new SecurityException();
                    }
                    String type = activity.getContentResolver().getType(uri);
                    if (type == null || !type.matches("image/(jpeg|jpg|png|webp|heic|heif|avif|gif|bmp)"))
                        throw new IllegalArgumentException();
                    long length = size(uri);
                    if (length > MAX_BYTES) throw new IllegalArgumentException();
                    String path = "/incoming/" + UUID.randomUUID();
                    images.put(path, new Image(uri, type));
                    metadata.put(new JSONObject().put("url", path).put("type", type).put("size", length)
                            .put("name", "order-" + images.size() + "." + type.substring(6)));
                }
            } catch (Exception error) {
                message("无法读取分享的图片，请从相册选择每张不超过 30 MB 的照片");
                return;
            }
            synchronized (this) {
                if (destroyed) return;
                incoming.putAll(images);
                while (incoming.size() > 2 * MAX_IMAGES) incoming.remove(incoming.keySet().iterator().next());
                pending = metadata;
            }
            activity.runOnUiThread(() -> {
                if (!destroyed) web.evaluateJavascript("window.receiveAndroidShares?.()", null);
            });
        });
    }

    synchronized String takeShares() {
        String json = pending.toString();
        pending = new JSONArray();
        return json;
    }

    // Never trust the length supplied by an external content provider.
    private static final class BoundedImage extends FilterInputStream {
        private int remaining = MAX_BYTES;
        BoundedImage(InputStream source) { super(source); }
        @Override public int read() throws IOException {
            int value = in.read();
            if (value >= 0 && --remaining < 0) throw new IOException("Image too large");
            return value;
        }
        @Override public int read(byte[] bytes, int off, int len) throws IOException {
            int read = in.read(bytes, off, Math.min(len, remaining + 1));
            if (read > 0 && (remaining -= read) < 0) throw new IOException("Image too large");
            return read;
        }
        @Override public int available() throws IOException { return Math.min(remaining, in.available()); }
        @Override public long skip(long n) throws IOException {
            long skipped = in.skip(Math.min(n, remaining));
            remaining -= (int) skipped;
            return skipped;
        }
    }

    WebResourceResponse incoming(String path) {
        Image image;
        synchronized (this) { image = incoming.remove(path); }
        Map<String, String> headers = Collections.singletonMap("Cache-Control", "no-store");
        if (image != null) {
            try {
                InputStream source = activity.getContentResolver().openInputStream(image.uri);
                if (source != null) return new WebResourceResponse(image.type, null, 200, "OK",
                        headers, new BoundedImage(source));
            } catch (IOException | RuntimeException ignored) {}
        }
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                headers, new ByteArrayInputStream(new byte[0]));
    }

    synchronized void destroy() {
        destroyed = true;
        backup = null;
        finishPicker(null);
        incoming.clear();
        io.shutdown();
        clearCameraFiles();
    }
}
