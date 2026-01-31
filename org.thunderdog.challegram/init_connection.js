/**
 * Frida Hook Script for Telegram-X (InitConnection Analysis) - v6.5 Force Capture
 * 
 * Improvements:
 * 1. Hooking ClassLoader.loadClass to achieve true zero-latency injection.
 * 2. Monitoring TdApi$SetTdlibParameters constructor as a fallback.
 * 3. Enhanced greedy logging for all TDLib communications.
 */

function deepParse(obj) {
    if (obj === null || obj === undefined) return null;
    var type = typeof obj;
    if (type !== 'object') return obj;

    try {
        var cls = obj.getClass();
        var clsName = cls.getName();

        if (clsName === "java.lang.String") return obj.toString();
        if (clsName.startsWith("java.lang.")) {
            var str = obj.toString();
            if (clsName === "java.lang.Boolean") return str === "true";
            if (!isNaN(str) && str.trim() !== "" && str.length < 16) return Number(str);
            return str;
        }

        if (cls.isArray()) {
            try {
                var ArrayTool = Java.use("java.lang.reflect.Array");
                var length = ArrayTool.getLength(obj);
                var jsArray = [];
                for (var i = 0; i < length; i++) {
                    jsArray.push(deepParse(ArrayTool.get(obj, i)));
                }
                return jsArray;
            } catch (e) { return "[Array Error]"; }
        }

        var result = {};
        result["_type"] = cls.getSimpleName();
        
        var currentCls = cls;
        while (currentCls !== null) {
            var fields = currentCls.getDeclaredFields();
            for (var i = 0; i < fields.length; i++) {
                var field = fields[i];
                var name = field.getName();
                
                if (name === "CONSTRUCTOR" || name.startsWith("$") || name === "serialVersionUID") continue;
                if (result.hasOwnProperty(name)) continue; 

                try {
                    field.setAccessible(true);
                    var value = field.get(obj);
                    if (value === null) {
                        result[name] = null;
                    } else {
                        var valCls = value.getClass();
                        var valClsName = valCls.getName();
                        if (valClsName.includes("org.drinkless.tdlib.TdApi") || valCls.isArray()) {
                            result[name] = deepParse(value);
                        } else {
                            var strVal = value.toString();
                            if (strVal.trim().startsWith('{') || strVal.trim().startsWith('[')) {
                                try {
                                    result[name] = JSON.parse(strVal);
                                } catch (e) { result[name] = strVal; }
                            } else {
                                if (strVal === "true") result[name] = true;
                                else if (strVal === "false") result[name] = false;
                                else if (!isNaN(strVal) && strVal.trim() !== "" && strVal.length < 16) result[name] = Number(strVal);
                                else result[name] = strVal;
                            }
                        }
                    }
                } catch (fieldErr) { result[name] = "[Field Error]"; }
            }
            currentCls = currentCls.getSuperclass();
            if (currentCls && currentCls.getName() === "java.lang.Object") break;
        }
        return result;
    } catch (e) { return "[Error] " + e; }
}

var isHooked = false;

function applyHooks(loader) {
    if (isHooked) return;
    Java.classFactory.loader = loader;
    
    try {
        // 1. Hook Gateway
        var Client = Java.use("org.drinkless.tdlib.Client");
        Client.class.getDeclaredMethods().forEach(function (method) {
            var params = method.getParameterTypes();
            if (params.length === 2 && params[0].getName().includes("Function")) {
                var actualName = method.getName();
                console.log("[+] 通信网关已锁定: " + actualName);
                Client[actualName].implementation = function (func, handler) {
                    console.log("\n" + "=".repeat(60));
                    console.log("[SEND] >>> " + func.$className);
                    console.log(JSON.stringify(deepParse(func), null, 2));
                    console.log("=".repeat(60));
                    return this[actualName](func, handler);
                };
            }
        });

        // 2. Fallback: Hook SetTdlibParameters constructor directly
        var SetParams = Java.use("org.drinkless.tdlib.TdApi$SetTdlibParameters");
        SetParams.$init.overloads.forEach(function(overload) {
            overload.implementation = function() {
                var res = this.$init.apply(this, arguments);
                console.log("\n[!] 捕获到 SetTdlibParameters 实例创建!");
                console.log(JSON.stringify(deepParse(this), null, 2));
                return res;
            };
        });

        isHooked = true;
        console.log("[+] v6.5 强制捕捉逻辑注入成功。");
    } catch (e) {}
}

Java.perform(function () {
    console.log("[+] Telegram-X Hook (v6.5) 启动...");

    // Strategy 1: Immediate scan
    Java.enumerateClassLoaders({
        onMatch: function (loader) {
            try {
                if (loader.findClass("org.drinkless.tdlib.Client")) {
                    applyHooks(loader);
                }
            } catch (e) {}
        },
        onComplete: function () {}
    });

    // Strategy 2: Hook ClassLoader.loadClass for late-loaded classes
    if (!isHooked) {
        var ClassLoader = Java.use("java.lang.ClassLoader");
        ClassLoader.loadClass.overload('java.lang.String').implementation = function (name) {
            var res = this.loadClass(name);
            if (!isHooked && name === "org.drinkless.tdlib.Client") {
                console.log("[+] 检测到 Client 类加载，立即挂载 Hook...");
                applyHooks(this);
            }
            return res;
        };
    }
    
    console.log("[!] 提示：如果依然抓不到 InitConnection，请尝试【清除应用数据】后再运行 spawn。");
});
