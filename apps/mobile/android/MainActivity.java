package com.maguanovel.mobile.preview;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.AtomicFile;
import android.view.WindowInsets;
import android.webkit.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.*;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private static final int LIMIT = 8 * 1024 * 1024;
    private static final ExecutorService DISK = Executors.newSingleThreadExecutor();
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private WebView page;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        page = new WebView(this);
        setContentView(page);
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            page.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        WebSettings settings = page.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setSaveFormData(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (url.startsWith(ORIGIN)) {
                    String name = url.substring(ORIGIN.length());
                    if (name.matches("(index\\.html|app\\.css|book\\.js|app\\.js|magua\\.png|launcher-atlas\\.png)")) {
                        String mime = name.endsWith(".js") ? "application/javascript" :
                            name.endsWith(".css") ? "text/css" : name.endsWith(".png") ? "image/png" : "text/html";
                        try {
                            return new WebResourceResponse(mime, name.endsWith(".png") ? null : "UTF-8", getAssets().open(name));
                        } catch (IOException ignored) { }
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        page.addJavascriptInterface(new Bridge(), "MaguaNative");
        page.loadUrl(ORIGIN+"index.html");
    }

    @Override public void onBackPressed() {
        page.evaluateJavascript("window.maguaBack && window.maguaBack()", result -> {
            if ("false".equals(result)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        network.shutdownNow();
        page.removeJavascriptInterface("MaguaNative");
        page.destroy();
        super.onDestroy();
    }

    private void reply(int id, boolean ok, String data) {
        String arg = data == null ? "null" : JSONObject.quote(data);
        runOnUiThread(() -> {
            if (!isDestroyed()) page.evaluateJavascript("window.maguaResult("+id+","+ok+","+arg+")",null);
        });
    }

    private String store(JSONObject input) throws Exception {
        String mode=input.getString("mode");
        if (!mode.matches("novel|fanfic|roleplay|creative")) throw new IOException();
        File root=new File(getNoBackupFilesDir(),mode);
        if (!root.isDirectory() && !root.mkdirs()) throw new IOException();
        AtomicFile file=new AtomicFile(new File(root,"shelf.json"));
        File previous=new File(root,"shelf.json.bak");
        String raw=file.getBaseFile().exists() || previous.exists()
            ? new String(file.readFully(),StandardCharsets.UTF_8) : null;
        if ("load".equals(input.getString("op"))) return raw;
        if (!"save".equals(input.getString("op"))) throw new IOException();
        int generation = raw == null ? 0 : new JSONObject(raw).getInt("generation");
        String text = input.getString("text");
        JSONObject next = new JSONObject(text);
        byte[] bytes=text.getBytes(StandardCharsets.UTF_8);
        if (generation!=input.getInt("base") || generation+1!=next.getInt("generation") ||
            !mode.equals(next.getString("mode")) || bytes.length>LIMIT) throw new IOException();
        FileOutputStream output=file.startWrite();
        try {
            output.write(bytes);
            output.getFD().sync();
            file.finishWrite(output);
        } catch(IOException ex) { file.failWrite(output); throw ex; }
        if (!java.util.Arrays.equals(file.readFully(),bytes)) throw new IOException();
        return "ok";
    }

    private String ask(JSONObject input) throws Exception {
        JSONObject message=new JSONObject().put("role","user").put("content",input.getString("text"));
        JSONObject body=new JSONObject().put("model","deepseek-flash")
            .put("messages",new JSONArray().put(message)).put("max_tokens",2048);
        HttpURLConnection conn=(HttpURLConnection)new URL("https://api.deepseek.com/chat/completions").openConnection();
        try {
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(90000);
            conn.setUseCaches(false);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("POST");
            conn.setRequestProperty("Content-Type","application/json");
            conn.setRequestProperty("Authorization","Bearer "+input.getString("key"));
            conn.setDoOutput(true);
            byte[] payload=body.toString().getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(payload.length);
            try(OutputStream out=conn.getOutputStream()){out.write(payload);}
            if (conn.getResponseCode()!=200) throw new IOException();
            ByteArrayOutputStream answer=new ByteArrayOutputStream();
            try(InputStream stream=conn.getInputStream()){
                byte[] block=new byte[4096];
                int n;
                while ((n=stream.read(block))!=-1){
                    answer.write(block,0,n);
                    if(answer.size()>LIMIT)throw new IOException();
                }
            }
            JSONObject choice=new JSONObject(answer.toString("UTF-8")).getJSONArray("choices").getJSONObject(0);
            String value=choice.getJSONObject("message").getString("content");
            if(value.trim().isEmpty() || !"stop".equals(choice.getString("finish_reason"))) throw new IOException();
            return value;
        } finally {conn.disconnect();}
    }

    public final class Bridge {
        @JavascriptInterface public void postMessage(String json) {
            try {
                JSONObject req=new JSONObject(json);
                int id=req.getInt("id");
                String op=req.getString("op");
                if ("export".equals(op)) {
                    runOnUiThread(()->{
                        try {
                            Intent intent=new Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT,req.optString("text"));
                            startActivity(Intent.createChooser(intent,"导出文本"));
                            reply(id,true,"ok");
                        } catch(Exception ex){ reply(id,false,"无法打开分享，请复制文本"); }
                    });
                    return;
                }
                boolean model="model".equals(op);
                (model ? network : DISK).execute(()->{
                    try { reply(id,true,model ? ask(req) : store(req)); }
                    catch(Exception ex){reply(id,false,model?"请求未完成，请检查网络、密钥和余额。正文未改变":"本机读写失败");}
                });
            } catch(JSONException ignored) { }
        }
    }
}
