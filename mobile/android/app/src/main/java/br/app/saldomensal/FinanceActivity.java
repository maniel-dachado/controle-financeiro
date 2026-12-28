package br.app.saldomensal;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.Toast;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.HashMap;
import java.util.UUID;

public final class FinanceActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final String CAMERA = "br.app.saldomensal.camera";
    private static final int PICK = 600, CAPTURE = 601, EXPORT = 602;
    private static final int GRANTS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private WebView webView;
    private ExportBridge exportBridge;
    private ValueCallback<Uri[]> chooser;
    private Uri capture;

    @Override protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setFitsSystemWindows(true);
        Button widget = new Button(this);
        widget.setText("Importar resumo para o widget");
        widget.setAllCaps(false);
        widget.setOnClickListener(v -> startActivity(new Intent(this, MainActivity.class)));
        layout.addView(widget, -1, -2);
        webView = new WebView(this);
        layout.addView(webView, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(layout);

        WebSettings settings = webView.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        settings.setGeolocationEnabled(false);
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.isForMainFrame() || !isHome(request.getUrl());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!"GET".equals(request.getMethod()) || !"https".equals(uri.getScheme())
                        || !HOST.equals(uri.getEncodedAuthority()) || (request.isForMainFrame() && !isHome(uri))) {
                    return blocked();
                }
                String path = uri.getEncodedPath();
                if (path == null || !path.matches("/[a-zA-Z0-9_@./-]+") || path.contains("..")) return blocked();
                String mime = mimeType(path);
                if (mime == null) return blocked();
                HashMap<String, String> headers = new HashMap<>();
                headers.put("Cache-Control", "no-store");
                headers.put("X-Content-Type-Options", "nosniff");
                headers.put("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; "
                        + "worker-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; "
                        + "object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'");
                try {
                    return new WebResourceResponse(mime, null, 200, "OK", headers,
                            getAssets().open(path.substring(1)));
                } catch (IOException error) {
                    return blocked();
                }
            }
        });
        webView.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                        FileChooserParams params) {
                if (chooser != null || !isHome(Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) {
                    callback.onReceiveValue(null);
                    return true;
                }
                chooser = callback;
                boolean image = false;
                for (String type : params.getAcceptTypes()) {
                    if (type.startsWith("image/")) image = true;
                }
                try {
                    if (image && params.isCaptureEnabled()) {
                        startCamera();
                    } else {
                        Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                                .addCategory(Intent.CATEGORY_OPENABLE)
                                .setType(image ? "image/*" : "*/*")
                                .putExtra(Intent.EXTRA_LOCAL_ONLY, true);
                        startActivityForResult(pick, PICK);
                    }
                } catch (IOException | RuntimeException error) {
                    finishChoice(null);
                    Toast.makeText(FinanceActivity.this, "Não foi possível abrir a câmera ou os arquivos.",
                            Toast.LENGTH_LONG).show();
                }
                return true;
            }
        });
        exportBridge = new ExportBridge(this);
        webView.addJavascriptInterface(exportBridge, "AndroidExport");
        webView.loadUrl(HOME);
    }

    private static boolean isHome(Uri uri) {
        return HOME.equals(uri.buildUpon().fragment(null).encodedQuery(null).build().toString());
    }

    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden", null,
                new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeType(String path) {
        if (path.equals("/index.html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        if (path.endsWith(".wasm")) return "application/wasm";
        if (path.endsWith(".gz")) return "application/gzip";
        return null;
    }

    private void startCamera() throws IOException {
        File photo = new File(getCacheDir(), UUID.randomUUID() + ".jpg");
        if (!photo.createNewFile()) throw new IOException();
        capture = Uri.parse("content://" + CAMERA + "/" + photo.getName());
        Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, capture).addFlags(GRANTS);
        camera.setClipData(ClipData.newRawUri("Foto", capture));
        startActivityForResult(camera, CAPTURE);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == EXPORT) {
            exportBridge.onActivityResult(request, result, data);
        } else if (request == PICK || request == CAPTURE) {
            Uri selected = null;
            if (result == RESULT_OK) {
                if (request == CAPTURE && capture != null) {
                    if (new File(getCacheDir(), capture.getLastPathSegment()).length() > 0) selected = capture;
                } else if (request == PICK && data != null && data.getData() != null
                        && "content".equals(data.getData().getScheme())
                        && !CAMERA.equals(data.getData().getAuthority())) {
                    selected = data.getData();
                }
            }
            finishChoice(selected);
        }
    }

    private File lastPhoto;

    private void finishChoice(Uri selected) {
        if (capture != null) {
            revokeUriPermission(capture, GRANTS);
            File photo = new File(getCacheDir(), capture.getLastPathSegment());
            if (capture.equals(selected)) {
                if (lastPhoto != null) lastPhoto.delete();
                lastPhoto = photo;
            } else photo.delete();
            capture = null;
        }
        ValueCallback<Uri[]> callback = chooser;
        chooser = null;
        if (callback != null) callback.onReceiveValue(selected == null ? null : new Uri[]{selected});
    }

    @Override public void onBackPressed() {
        if (webView.canGoBack()) webView.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        finishChoice(null);
        if (lastPhoto != null) lastPhoto.delete();
        webView.removeJavascriptInterface("AndroidExport");
        ((LinearLayout) webView.getParent()).removeView(webView);
        webView.destroy();
        super.onDestroy();
    }

    // Somente a câmera escolhida recebe acesso temporário à foto desta captura.
    public static final class CameraProvider extends ContentProvider {
        @Override public boolean onCreate() { return true; }

        private File photo(Uri uri) {
            String path = uri.getEncodedPath();
            if (!CAMERA.equals(uri.getAuthority()) || path == null || !path.matches("/[a-f0-9-]{36}\\.jpg")) {
                throw new IllegalArgumentException("Foto inválida.");
            }
            return new File(getContext().getCacheDir(), path.substring(1));
        }

        @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
            File file = photo(uri);
            if (!file.isFile()) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode)
                    & ~ParcelFileDescriptor.MODE_CREATE);
        }

        @Override public String getType(Uri uri) { return "image/jpeg"; }

        @Override public Cursor query(Uri uri, String[] columns, String selection, String[] args, String order) {
            File file = photo(uri);
            if (columns == null) columns = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
            MatrixCursor cursor = new MatrixCursor(columns);
            MatrixCursor.RowBuilder row = cursor.newRow();
            for (String column : columns) {
                if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(file.getName());
                else if (OpenableColumns.SIZE.equals(column)) row.add(file.length());
                else row.add(null);
            }
            return cursor;
        }

        @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
        @Override public int update(Uri uri, ContentValues values, String where, String[] args) { return 0; }
        @Override public int delete(Uri uri, String where, String[] args) { return 0; }
    }
}
