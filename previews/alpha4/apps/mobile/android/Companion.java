package com.maguanovel.mobile.companion;

import android.graphics.Bitmap;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;

// The development endpoint is a build input, never taken from a scanned code.
final class Companion {
    interface Link { String request(JSONObject body) throws Exception; }
    private static volatile Link link;
    static boolean privateTest(){return "magua:alpha".equals(PreviewConfig.URL);}
    static synchronized void activate(android.content.Context context,String code) throws Exception {
        if (!privateTest() || link!=null) return;
        boolean fresh=code!=null && !code.isEmpty();
        if(!fresh) code=vault(context,"readAccess",new JSONObject());
        Link verified=(Link)Class.forName("com.maguanovel.mobile.companion.AlphaLink")
            .getConstructor(String.class).newInstance(code);
        if(fresh && context!=null)vault(context,"saveAccess",new JSONObject().put("token",code));
        link=verified;
    }
    /** Bind one expiring session to this app and endpoint. The wrapping key never leaves AndroidKeyStore. */
    static String vault(android.content.Context context,String op,JSONObject request) throws Exception {
        android.content.SharedPreferences prefs=context.getSharedPreferences("preview",0);
        boolean access=op.equals("readAccess")||op.equals("saveAccess");
        String slot=access?"testAccess":"deviceSession";
        if("remembered".equals(op))return prefs.contains(slot)?"yes":null;
        if("forget".equals(op)){
            if(!prefs.edit().remove(slot).commit())throw new IOException();
            return "ok";
        }
        String alias=access?"magua-test-access-1":"magua-link-v1";
        java.security.KeyStore keys=java.security.KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        javax.crypto.Cipher cipher=javax.crypto.Cipher.getInstance("AES/GCM/NoPadding");
        byte[] aad=PreviewConfig.URL.getBytes(StandardCharsets.UTF_8);
        if("remember".equals(op)||"saveAccess".equals(op)){
            String token=request.getString("token");
            if(!token.matches("[a-zA-Z0-9_-]{32}"))throw new IOException();
            if(!keys.containsAlias(alias)){
                javax.crypto.KeyGenerator gen=javax.crypto.KeyGenerator.getInstance("AES","AndroidKeyStore");
                gen.init(new android.security.keystore.KeyGenParameterSpec.Builder(alias,
                    android.security.keystore.KeyProperties.PURPOSE_ENCRYPT|android.security.keystore.KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes("GCM").setEncryptionPaddings("NoPadding").setKeySize(256).build());
                gen.generateKey();
            }
            cipher.init(javax.crypto.Cipher.ENCRYPT_MODE,keys.getKey(alias,null));
            cipher.updateAAD(aad);
            ByteArrayOutputStream bytes=new ByteArrayOutputStream();
            if(cipher.getIV().length!=12)throw new IOException();
            bytes.write(cipher.getIV());
            bytes.write(cipher.doFinal(token.getBytes(StandardCharsets.UTF_8)));
            if(!prefs.edit().putString(slot,android.util.Base64.encodeToString(bytes.toByteArray(),android.util.Base64.NO_WRAP)).commit())throw new IOException();
            return "ok";
        }
        byte[] bytes=android.util.Base64.decode(prefs.getString(slot,""),android.util.Base64.NO_WRAP);
        if(bytes.length!=60)throw new IOException();
        cipher.init(javax.crypto.Cipher.DECRYPT_MODE,keys.getKey(alias,null),new javax.crypto.spec.GCMParameterSpec(128,bytes,0,12));
        cipher.updateAAD(aad);
        return new String(cipher.doFinal(bytes,12,bytes.length-12),StandardCharsets.UTF_8);
    }

    static String send(JSONObject body) throws Exception {
        String endpoint = PreviewConfig.URL;
        if (!privateTest() && !endpoint.equals("http://127.0.0.1:43127/v1") &&
            !endpoint.matches("https://[A-Za-z0-9.\\-]+(:[0-9]+)?/v1")) throw new IOException();
        String action = body.getString("action");
        if (!action.matches("signup|login|resume|recover|revoke|status|heartbeat|market|pair|unlink|offer|stop|list|get|save")) throw new IOException();
        body.put("kind", "android");
        byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > 600000) throw new IOException();
        if(privateTest())return link.request(body);
        HttpURLConnection c = (HttpURLConnection)new URL(endpoint).openConnection();
        c.setRequestMethod("POST");
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(8000);
        c.setReadTimeout(10000);
        c.setUseCaches(false);
        c.setDoOutput(true);
        c.setRequestProperty("Content-Type","application/json");
        c.setFixedLengthStreamingMode(bytes.length);
        try {
            try (OutputStream out = c.getOutputStream()) { out.write(bytes); }
            int status = c.getResponseCode();
            if (status>=300 && status<400) throw new IOException();
            try (InputStream in = status<300 ? c.getInputStream() : c.getErrorStream()) {
                if (in == null) throw new IOException();
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                byte[] part = new byte[8192];
                int n;
                while ((n=in.read(part))!=-1) {
                    if (output.size()+n>850000) throw new IOException();
                    output.write(part,0,n);
                }
                return new String(output.toByteArray(),StandardCharsets.UTF_8);
            }
        } finally { c.disconnect(); }
    }
    static String pin(Bitmap picture) throws Exception {
        int w=picture.getWidth(),h=picture.getHeight();
        if (w>4096 || h>4096) throw new IOException();
        int[] pixels=new int[w*h];
        picture.getPixels(pixels,0,w,0,0,w,h);
        BinaryBitmap image=new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(w,h,pixels)));
        String value=new QRCodeReader().decode(image).getText();
        if(!value.matches("[0-9]{8}")) throw new IOException();
        return value;
    }
}
