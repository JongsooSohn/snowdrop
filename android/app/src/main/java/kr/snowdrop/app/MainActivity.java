package kr.snowdrop.app;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceError;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    private static final int PICK_ATTACHMENT = 601;
    private static final int SAVE_BACKUP = 602;
    private final Uri origin = Uri.parse(BuildConfig.SNOWDROP_URL);
    private WebView web;
    private LinearLayout frame;
    private LinearLayout problem;
    private ValueCallback<Uri[]> files;
    private String backup;
    private static final int SAVE_ATTACHMENT = 603;
    private byte[] attachment;

    @Override public void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        frame = new LinearLayout(this);
        frame.setOrientation(LinearLayout.VERTICAL);
        frame.setBackgroundColor(Color.rgb(17, 17, 19));
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            if (android.os.Build.VERSION.SDK_INT >= 30) {
                var bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            }
            return insets;
        });
        setContentView(frame);
        getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(17, 17, 19));
        frame.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri target = request.getUrl();
                if (sameOrigin(target)) return false;
                // Legacy catalog links open in the external browser only.
                boolean intermuz = "http".equalsIgnoreCase(target.getScheme())
                        && ("www.intermuz.com".equalsIgnoreCase(target.getAuthority()) || "intermuz.com".equalsIgnoreCase(target.getAuthority()))
                        && "/shp/Prod/ProdOfMusc".equals(target.getPath());
                if (request.isForMainFrame() && request.hasGesture() && ("https".equalsIgnoreCase(target.getScheme()) || intermuz)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, target)); }
                    catch (ActivityNotFoundException ignored) { toast("링크를 열 수 없습니다."); }
                }
                return true;
            }

            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showProblem("Snowdrop에 연결할 수 없습니다.");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams preferences) {
                if (!sameOrigin(Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) return false;
                if (files != null) files.onReceiveValue(null);
                files = callback;
                try {
                    Intent picker = preferences.createIntent();
                    picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, preferences.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                    startActivityForResult(picker, PICK_ATTACHMENT);
                }
                catch (ActivityNotFoundException exception) { files.onReceiveValue(null); files = null; }
                return true;
            }
        });
        web.addJavascriptInterface(new BackupAccess(), "SnowdropAndroid");
        if ("snowdrop.invalid".equals(origin.getHost())) showProblem("앱에 Snowdrop 서버 주소가 설정되지 않았습니다.");
        else if (savedState == null || web.restoreState(savedState) == null) web.loadUrl(BuildConfig.SNOWDROP_URL);
    }

    private boolean sameOrigin(Uri target) {
        if (target == null || target.getHost() == null) return false;
        int port = target.getPort() < 0 ? 443 : target.getPort();
        int expected = origin.getPort() < 0 ? 443 : origin.getPort();
        return "https".equalsIgnoreCase(target.getScheme()) && target.getHost().equalsIgnoreCase(origin.getHost()) && port == expected;
    }

    private void showProblem(String message) {
        if (problem != null) frame.removeView(problem);
        web.setVisibility(WebView.GONE);
        problem = new LinearLayout(this);
        problem.setPadding(32,32,32,32);
        problem.setOrientation(LinearLayout.VERTICAL);
        TextView label = new TextView(this);
        label.setText(message);
        problem.addView(label);
        if (!"snowdrop.invalid".equals(origin.getHost())) {
            Button retry = new Button(this);
            retry.setText("다시 연결");
            retry.setOnClickListener(v -> {
                frame.removeView(problem);
                problem = null;
                web.setVisibility(WebView.VISIBLE);
                web.loadUrl(BuildConfig.SNOWDROP_URL);
            });
            problem.addView(retry);
        }
        frame.addView(problem);
    }

    private void toast(String text) { Toast.makeText(this,text,Toast.LENGTH_SHORT).show(); }

    private final class BackupAccess {
        @JavascriptInterface public void saveAttachment(String filename, String encoded) {
            if (encoded == null || encoded.length() > 16 * 1024 * 1024 || filename == null || filename.length() > 180) return;
            final byte[] bytes;
            try { bytes = android.util.Base64.decode(encoded, android.util.Base64.DEFAULT); }
            catch (IllegalArgumentException invalid) { return; }
            runOnUiThread(() -> {
                if (web.getUrl() == null || !sameOrigin(Uri.parse(web.getUrl())) || attachment != null) return;
                attachment = bytes;
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                save.addCategory(Intent.CATEGORY_OPENABLE);
                save.setType("application/octet-stream");
                save.putExtra(Intent.EXTRA_TITLE, filename.replace('/', '_').replace((char) 92, '_'));
                try { startActivityForResult(save, SAVE_ATTACHMENT); }
                catch (ActivityNotFoundException unavailable) { attachment = null; toast("파일을 저장할 수 없습니다."); }
            });
        }
        @JavascriptInterface public void saveBackup(String filename, String value) {
            runOnUiThread(() -> {
                String address=web.getUrl();
                if (address==null || !sameOrigin(Uri.parse(address)) || backup!=null ||
                    !filename.matches("snowdrop-archive-[0-9]+(?:-part-[0-9]+)?\\.json") || value.length()>190_000_000) return;
                backup=value;
                Intent create=new Intent(Intent.ACTION_CREATE_DOCUMENT);
                create.addCategory(Intent.CATEGORY_OPENABLE);
                create.setType("application/json");
                create.putExtra(Intent.EXTRA_TITLE,filename);
                try { startActivityForResult(create,SAVE_BACKUP); }
                catch (ActivityNotFoundException exception) { backup=null;toast("백업 파일을 저장할 수 없습니다."); }
            });
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request,result,data);
        if (request==PICK_ATTACHMENT && files!=null) {
            if (result == RESULT_OK && data != null && data.getClipData() != null) {
                android.content.ClipData clip = data.getClipData();
                Uri[] selected = new Uri[clip.getItemCount()];
                for (int i = 0; i < selected.length; i++) selected[i] = clip.getItemAt(i).getUri();
                files.onReceiveValue(selected);
            } else {
                files.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));
            }
            files=null;
        } else if (request == SAVE_ATTACHMENT) {
            byte[] bytes = attachment;
            attachment = null;
            Uri target = data == null ? null : data.getData();
            if (result != RESULT_OK || target == null || bytes == null) return;
            new Thread(() -> {
                try (OutputStream output = getContentResolver().openOutputStream(target, "wt")) {
                    if (output == null) throw new java.io.IOException("No output stream");
                    output.write(bytes);
                    runOnUiThread(() -> toast("파일을 저장했습니다."));
                } catch (Exception error) { runOnUiThread(() -> toast("파일을 저장하지 못했습니다.")); }
            }, "save-chat-attachment").start();
        } else if (request==SAVE_BACKUP) {
            String content=backup;
            backup=null;
            Uri target=data==null?null:data.getData();
            if (result!=RESULT_OK || target==null || content==null) return;
            new Thread(() -> {
                try (OutputStream output=getContentResolver().openOutputStream(target,"wt")) {
                    if (output==null) throw new java.io.IOException("No output stream");
                    output.write(content.getBytes(StandardCharsets.UTF_8));
                    runOnUiThread(() -> toast("백업 파일을 저장했습니다."));
                } catch (Exception error) { runOnUiThread(() -> toast("백업 파일을 저장하지 못했습니다.")); }
            },"save-snowdrop-backup").start();
        }
    }

    @Override protected void onSaveInstanceState(Bundle outState) {
        web.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if(files!=null)files.onReceiveValue(null);
        if(web!=null){
            web.removeJavascriptInterface("SnowdropAndroid");
            frame.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }
}
