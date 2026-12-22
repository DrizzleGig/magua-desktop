package com.maguanovel.mobile.preview;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.AtomicFile;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.*;
import android.widget.FrameLayout;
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
        // WebView may paint over its own padding. Size its parent around the
        // status bar, keyboard, camera cutout and gesture area on Android 15+.
        FrameLayout frame = new FrameLayout(this);
        frame.addView(page);
        setContentView(frame);
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            frame.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.ime() | WindowInsets.Type.displayCutout());
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                boolean dark = getResources().getConfiguration().isNightModeActive();
                frame.setBackgroundColor(dark ? 0xff1d1e26 : 0xffffffff);
                int light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                WindowInsetsController controller = v.getWindowInsetsController();
                if (controller != null) controller.setSystemBarsAppearance(dark ? 0 : light, light);
                return WindowInsets.CONSUMED;
            });
            frame.requestApplyInsets();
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

    private int requestId = -1;
    private String exportText;

    private void choose(int id, JSONObject req, boolean exporting) {
        if (requestId!=-1) {reply(id,false,"请先完成当前选择");return;}
        Intent intent=new Intent(exporting ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        if (exporting) {
            String name=req.optString("name");
            intent.setType(name.endsWith(".json") ? "application/json" : "text/markdown");
            intent.putExtra(Intent.EXTRA_TITLE,name);
            exportText=req.optString("text");
        } else {
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"text/plain","text/markdown","application/json","application/octet-stream"});
        }
        requestId=id;
        try { startActivityForResult(intent,71); }
        catch(Exception ex){ requestId=-1;exportText=null;reply(id,false,"无法打开系统文件选择器"); }
    }

    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if(code!=71||requestId<0)return;
        final int id=requestId;
        final String writing=exportText;
        requestId=-1;exportText=null;
        if(result!=RESULT_OK||data==null||data.getData()==null){reply(id,true,null);return;}
        final Uri uri=data.getData();
        if(!"content".equals(uri.getScheme())){reply(id,false,"请通过系统文件选择器选择文档");return;}
        DISK.execute(()->{
            try {
                if(writing!=null){
                    try(OutputStream out=getContentResolver().openOutputStream(uri,"wt")){
                        if(out==null)throw new IOException();
                        out.write(writing.getBytes(StandardCharsets.UTF_8));
                    }
                    reply(id,true,"ok");
                }else{
                    String name="";
                    String col=android.provider.OpenableColumns.DISPLAY_NAME;
                    try(android.database.Cursor c=getContentResolver().query(uri,new String[]{col},null,null,null)){
                        if(c!=null&&c.moveToFirst())name=c.getString(0);
                    }
                    ByteArrayOutputStream bytes=new ByteArrayOutputStream();
                    try(InputStream stream=getContentResolver().openInputStream(uri)){
                        if(stream==null)throw new IOException();
                        byte[] block=new byte[8192];int n;
                        while((n=stream.read(block))!=-1){
                            if(bytes.size()+n>LIMIT)throw new IOException();
                            bytes.write(block,0,n);
                        }
                    }
                    String raw=StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString();
                    reply(id,true,new JSONObject().put("name",name).put("text",raw).toString());
                }
            }catch(Exception ex){reply(id,false,writing==null?"请检查文件是否为 8 MiB 内的 UTF-8 文本":"未能导出，请检查可用空间");}
        });
    }
    public final class Bridge {
        @JavascriptInterface public void postMessage(String json) {
            try {
                JSONObject req=new JSONObject(json);
                int id=req.getInt("id");
                String op=req.getString("op");
                if ("export".equals(op) || "pick".equals(op)) {
                    runOnUiThread(()->choose(id,req,"export".equals(op)));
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
