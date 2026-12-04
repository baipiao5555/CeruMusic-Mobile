package com.ceru.music.mobile;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * 播放缓存：把 audio 的远程地址换成本机代理地址，边播边落盘，重听直接读本地。
 * 同一个服务还负责本机音乐的 /local 流（按 MediaStore id 直出，不落盘）。
 */
@CapacitorPlugin(name = "AudioCache")
public class AudioCachePlugin extends Plugin {
    /** 缓存上限 512MB，超出按最久未用淘汰。 */
    private static final long MAX_BYTES = 512L * 1024 * 1024;

    private AudioCacheServer server;

    private synchronized AudioCacheServer server() {
        if (server == null) {
            server = new AudioCacheServer(getContext(), new File(getContext().getCacheDir(), "audio"), MAX_BYTES);
        }
        return server;
    }

    @PluginMethod
    public void registerStream(PluginCall call) {
        try {
            JSObject supplied = call.getObject("headers", new JSObject());
            Map<String, String> headers = new HashMap<>();
            for (Iterator<String> keys = supplied.keys(); keys.hasNext();) {
                String key = keys.next();
                Object value = supplied.opt(key);
                if (value instanceof String) headers.put(key, (String) value);
            }
            String id = server().registerStream(call.getString("url", ""), headers);
            JSObject result = new JSObject();
            result.put("id", id);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("无法登记音频流");
        }
    }

    @PluginMethod
    public void releaseStream(PluginCall call) {
        server().releaseStream(call.getString("id", ""));
        call.resolve();
    }

    @PluginMethod
    public void start(PluginCall call) {
        try {
            AudioCacheServer instance = server();
            int port = instance.start();
            JSObject result = new JSObject();
            result.put("port", port);
            result.put("token", instance.token());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("缓存服务启动失败: " + error.getMessage());
        }
    }

    @PluginMethod
    public void size(PluginCall call) {
        JSObject result = new JSObject();
        result.put("bytes", server().size());
        call.resolve(result);
    }

    @PluginMethod
    public void clear(PluginCall call) {
        server().clear();
        JSObject result = new JSObject();
        result.put("bytes", 0);
        call.resolve(result);
    }
}
