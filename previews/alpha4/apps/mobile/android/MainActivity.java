package com.maguanovel.mobile.companion;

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
    private final ExecutorService models = Executors.newSingleThreadExecutor();
    private volatile HttpURLConnection currentModel;
    private volatile int generating = -1;
    private WebView page;

    private static final String ACCOUNT_ENDPOINT = "https://sync.maguanovel.com/account/v1";

    // Enable WebView fetch only when the packaged public client declares the pinned account endpoint.
    private boolean accountClient() {
        if (!"magua:public".equals(PreviewConfig.URL)) return false;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
                getAssets().open("account-v1.txt"), StandardCharsets.UTF_8))) {
            return ACCOUNT_ENDPOINT.equals(reader.readLine()) && reader.readLine()==null;
        } catch (IOException ignored) { return false; }
    }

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
        final boolean accounts = accountClient();
        settings.setBlockNetworkLoads(!accounts);
        settings.setDomStorageEnabled(accounts);
        settings.setSaveFormData(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                if (accounts && !r.isForMainFrame() && ACCOUNT_ENDPOINT.equals(url)
                        && ("POST".equals(r.getMethod()) || "OPTIONS".equals(r.getMethod()))) return null;
                if (url.startsWith(ORIGIN)) {
                    String name = url.substring(ORIGIN.length());
                    if (name.matches("(index\\.html|app\\.css|book\\.js|app\\.js|friends\\.js|friends\\.css|ferry\\.png|roleplay-scene\\.png|magua\\.png|launcher-atlas\\.png)")) {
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

    private android.speech.tts.TextToSpeech speech;
    private int reading=-1;
    private void finishReading(int id, boolean ok) {
        if (reading!=id) return;
        reading=-1;
        if (speech!=null) {speech.stop();speech.shutdown();speech=null;}
        reply(id,ok,ok?"ok":"未找到可用的本地中文语音，请检查系统朗读设置");
    }
    private void readLocal(int id,String text) {
        if (reading!=-1) finishReading(reading,true);
        if (text.trim().isEmpty()||text.length()>100000) {reply(id,false,"请选取一段文字朗读");return;}
        reading=id;
        try {
            speech=new android.speech.tts.TextToSpeech(this,status->page.post(()->{
                if (isDestroyed()||reading!=id) return;
                try {
                    if (status!=android.speech.tts.TextToSpeech.SUCCESS) throw new IOException();
                    android.speech.tts.Voice selected=null;
                    for(android.speech.tts.Voice v:speech.getVoices()){
                        if (v.isNetworkConnectionRequired()||!"zh".equals(v.getLocale().getLanguage()))continue;
                        if (v.getFeatures()!=null&&v.getFeatures().contains("notInstalled"))continue;
                        selected=v;
                        if ("CN".equals(v.getLocale().getCountry()))break;
                    }
                    if (selected==null||speech.setVoice(selected)!=0) throw new IOException();
                    speech.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener(){
                        public void onStart(String key){}
                        public void onDone(String key){if ("end".equals(key))runOnUiThread(()->finishReading(id,true));}
                        public void onError(String key){runOnUiThread(()->finishReading(id,false));}
                    });
                    for(int i=0;i<text.length();){
                        int end=Math.min(i+1000,text.length());
                        if(end<text.length()&&Character.isHighSurrogate(text.charAt(end-1)))--end;
                        String tag=end==text.length()?"end":String.valueOf(i);
                        if (speech.speak(text.substring(i,end),android.speech.tts.TextToSpeech.QUEUE_ADD,null,tag)!=0)throw new IOException();
                        i=end;
                    }
                }catch(Exception denied){finishReading(id,false);}
            }));
        }catch(Exception denied){finishReading(id,false);}
    }
    @Override protected void onPause(){
        if(reading!=-1)finishReading(reading,true);
        super.onPause();
    }
    @Override protected void onDestroy() {
        if(reading!=-1)finishReading(reading,true);
        generating=-1;
        HttpURLConnection active=currentModel;
        if(active!=null)network.execute(active::disconnect);
        models.shutdownNow();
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
        String account=input.optString("vault","");
        if (!account.isEmpty() && !account.matches("[a-f0-9-]{36}")) throw new IOException();
        File base=account.isEmpty()?getNoBackupFilesDir():new File(getNoBackupFilesDir(),"accounts/"+account);
        File root=new File(base,mode);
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

    private String streamed(HttpURLConnection conn,int id) throws Exception {
        StringBuilder text=new StringBuilder();
        boolean stopped=false;
        int total=0;
        try(BufferedReader reader=new BufferedReader(new InputStreamReader(conn.getInputStream(),StandardCharsets.UTF_8))){
            String line;
            while((line=reader.readLine())!=null){
                total+=line.length();
                if(total>2000000||generating!=id)throw new IOException();
                if(!line.startsWith("data:"))continue;
                String data=line.substring(5).trim();
                if("[DONE]".equals(data)){
                    if(!stopped||text.toString().trim().isEmpty())throw new IOException();
                    return text.toString();
                }
                JSONObject event=new JSONObject(data);
                if(event.has("error"))throw new IOException();
                JSONArray choices=event.getJSONArray("choices");
                if(choices.length()==0)continue;
                JSONObject choice=choices.getJSONObject(0);
                if(stopped)throw new IOException();
                if(!choice.isNull("finish_reason")){
                    if(!"stop".equals(choice.getString("finish_reason")))throw new IOException();
                    stopped=true;
                }
                JSONObject delta=choice.optJSONObject("delta");
                if(delta==null||delta.isNull("content"))continue;
                String part=delta.getString("content");
                text.append(part);
                if(text.length()>12000)throw new IOException();
                runOnUiThread(()->{
                    if(!isDestroyed())page.evaluateJavascript("window.maguaChunk("+id+","+JSONObject.quote(part)+")",null);
                });
            }
        }
        throw new IOException();
    }

    private String ask(JSONObject input) throws Exception {
        int id=input.getInt("id");
        boolean streaming="modelStream".equals(input.getString("op"));
        if(input.getString("text").length()>100000||!input.getString("key").matches("[!-~]{1,256}"))throw new IOException();
        JSONObject message=new JSONObject().put("role","user").put("content",input.getString("text"));
        JSONObject body=new JSONObject().put("model","deepseek-flash").put("stream",streaming)
            .put("messages",new JSONArray().put(message)).put("max_tokens",2048);
        HttpURLConnection conn=(HttpURLConnection)new URL("https://api.deepseek.com/chat/completions").openConnection();
        try {
            currentModel=conn;
            if(generating!=id)throw new IOException();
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
            if(streaming)return streamed(conn,id);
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
        } finally {currentModel=null;conn.disconnect();}
    }

    private int requestId = -1;
    private String exportText;

    private void choose(int id, JSONObject req, boolean exporting) {
        if (requestId!=-1) {reply(id,false,"请先完成当前选择");return;}
        Intent intent=new Intent(exporting ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        boolean portrait="portrait".equals(req.optString("op"));
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        if (exporting) {
            String name=req.optString("name");
            intent.setType(name.endsWith(".json") ? "application/json" : "text/markdown");
            intent.putExtra(Intent.EXTRA_TITLE,name);
            exportText=req.optString("text");
        } else if (portrait) {
            intent.setType("image/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","image/webp"});
        } else {
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"text/plain","text/markdown","application/json","application/octet-stream"});
        }
        requestId=id;
        try { startActivityForResult(intent,portrait?73:71); }
        catch(Exception ex){ requestId=-1;exportText=null;reply(id,false,"无法打开系统文件选择器"); }
    }

    @Override protected void onActivityResult(int code,int result,Intent data) {
        super.onActivityResult(code,result,data);
        if(code==72&&requestId>=0){
            int pending=requestId;
            requestId=-1;
            if(result!=RESULT_OK||data==null){reply(pending,true,null);return;}
            try {
                android.graphics.Bitmap picture=(android.graphics.Bitmap)data.getExtras().get("data");
                network.execute(()->{
                    try { reply(pending,true,Companion.pin(picture)); }
                    catch(Exception e){reply(pending,false,"没有识别出配对码，请靠近拍摄或输入 8 位数字");}
                });
            } catch(Exception e){reply(pending,false,"可改为输入配对码");}
            return;
        }
        if((code!=71&&code!=73)||requestId<0)return;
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
                    if(code==73){
                        byte[] encoded=bytes.toByteArray();
                        android.graphics.BitmapFactory.Options opts=new android.graphics.BitmapFactory.Options();
                        opts.inJustDecodeBounds=true;
                        android.graphics.BitmapFactory.decodeByteArray(encoded,0,encoded.length,opts);
                        if(opts.outWidth<=0||opts.outHeight<=0||opts.outWidth>16000||opts.outHeight>16000)throw new IOException();
                        opts.inJustDecodeBounds=false;
                        opts.inSampleSize=1;
                        while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>1024)opts.inSampleSize*=2;
                        android.graphics.Bitmap image=android.graphics.BitmapFactory.decodeByteArray(encoded,0,encoded.length,opts);
                        if(image==null)throw new IOException();
                        android.graphics.Bitmap small=android.media.ThumbnailUtils.extractThumbnail(image,160,160);
                        bytes.reset();
                        if(!small.compress(android.graphics.Bitmap.CompressFormat.JPEG,85,bytes))throw new IOException();
                        reply(id,true,"data:image/jpeg;base64,"+android.util.Base64.encodeToString(bytes.toByteArray(),android.util.Base64.NO_WRAP));
                        return;
                    }
                    String raw=StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(bytes.toByteArray())).toString();
                    reply(id,true,new JSONObject().put("name",name).put("text",raw).toString());
                }
            }catch(Exception ex){reply(id,false,code==73?"请选择 8 MiB 内的图片":writing==null?"请检查文件是否为 8 MiB 内的 UTF-8 文本":"未能导出，请检查可用空间");}
        });
    }
    public final class Bridge {
        @JavascriptInterface public boolean localReader(){return true;}
        @JavascriptInterface public boolean isCompanion() { return true; }
        @JavascriptInterface public void postMessage(String json) {
            try {
                JSONObject req=new JSONObject(json);
                int id=req.getInt("id");
                String op=req.getString("op");
                if("readLocal".equals(op)){
                    String line=req.getString("text");
                    runOnUiThread(()->readLocal(id,line));return;
                }
                if("stopLocal".equals(op)){
                    runOnUiThread(()->{if(reading!=-1)finishReading(reading,true);reply(id,true,"ok");});return;
                }
                if(op.matches("remember|remembered|forget|resume")){
                    DISK.execute(()->{
                        try {reply(id,true,Companion.vault(MainActivity.this,op,req));}
                        catch(Exception ex){reply(id,false,"设备未能保存或读取登录状态，请使用登录码");}
                    });
                    return;
                }
                if ("export".equals(op) || "pick".equals(op) || "portrait".equals(op)) {
                    runOnUiThread(()->choose(id,req,"export".equals(op)));
                    return;
                }
                if ("relay".equals(op)) {
                    if ("magua:public".equals(PreviewConfig.URL)) {
                        reply(id,false,"公开测试版仅支持本机使用。");
                        return;
                    }
                    network.execute(()->{
                        try {
                            android.content.SharedPreferences prefs=getSharedPreferences("preview",MODE_PRIVATE);
                            String installation=prefs.getString("id",null);
                            if(installation==null){
                                installation=java.util.UUID.randomUUID().toString();
                                if(!prefs.edit().putString("id",installation).commit())throw new IOException();
                            }
                            try {Companion.activate(MainActivity.this,req.optString("activation",""));}
                            catch(Exception e){reply(id,false,"请在首次连接时填写本次内测的 32 位连接码。");return;}
                            reply(id,true,Companion.send(req.getJSONObject("request").put("installation",installation)));
                        }
                        catch(Exception ex){reply(id,false,"未连接到测试服务，或本次同步内容过长。原稿已保留。");}
                    });
                    return;
                }
                if ("scan".equals(op)) {
                    runOnUiThread(()->{
                        if(requestId!=-1){reply(id,false,"请完成当前选择");return;}
                        requestId=id;
                        try{startActivityForResult(new Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE),72);}
                        catch(Exception ex){requestId=-1;reply(id,false,"未找到相机，请输入配对码");}
                    });
                    return;
                }
                if("cancelReply".equals(op)){
                    if(generating==req.getInt("target")){
                        generating=-1;
                        HttpURLConnection active=currentModel;
                        if(active!=null)network.execute(active::disconnect);
                    }
                    reply(id,true,"ok");return;
                }
                boolean model="model".equals(op)||"modelStream".equals(op);
                if(model){
                    if(generating!=-1){reply(id,false,"上一段回复仍在生成");return;}
                    generating=id;
                }
                (model ? models : DISK).execute(()->{
                    try { reply(id,true,model ? ask(req) : store(req)); }
                    catch(Exception ex){reply(id,false,model?"请求未完成，请检查网络、密钥和余额。正文未改变":"本机读写失败");}
                    finally {if(model&&generating==id)generating=-1;}
                });
            } catch(JSONException ignored) { }
        }
    }
}
