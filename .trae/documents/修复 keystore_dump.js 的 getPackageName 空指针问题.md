## 问题原因
- 当前实现调用 ActivityThread.currentApplication()，在应用尚未完成初始化或在非主进程时可能返回 null，随后调用 getApplicationContext() 触发 TypeError。

## 修复方案
- 将 getPackageName 改为“多重回退”实现，避免 null 并在所有常见场景取到包名：
  1. 优先：ActivityThread.currentApplication()?.getPackageName()
  2. 回退：ActivityThread.currentPackageName()
  3. 回退：AppGlobals.getInitialPackage()
  4. 兜底：读取 /proc/self/cmdline 并去除 \0 得到进程名（通常为包名）
  5. 若仍失败，返回 "unknown"，避免抛异常导致脚本中断

## 代码改动点
- 同步修改以下两处文件中的 getPackageName 方法，保持实现一致：
  - [keystore_dump.js](file:///Users/zest/myworks/hooker/js/keystore_dump.js#L38-L42)
  - [keystore_dump.js](file:///Users/zest/myworks/hooker/com.instagram.android/keystore_dump.js#L39-L45)
- 不改动其余逻辑（证书导出、打印、hook 点保持不变）。

## 新方法示例
```javascript
function getPackageName() {
  try {
    var ActivityThread = Java.use('android.app.ActivityThread');
    var app = ActivityThread.currentApplication();
    if (app) return app.getPackageName();
  } catch (_) {}
  try {
    var ActivityThread = Java.use('android.app.ActivityThread');
    var pkg = ActivityThread.currentPackageName();
    if (pkg) return pkg;
  } catch (_) {}
  try {
    var AppGlobals = Java.use('android.app.AppGlobals');
    var initialPkg = AppGlobals.getInitialPackage();
    if (initialPkg) return initialPkg;
  } catch (_) {}
  try {
    var FileReader = Java.use('java.io.FileReader');
    var BufferedReader = Java.use('java.io.BufferedReader');
    var r = BufferedReader.$new(FileReader.$new('/proc/self/cmdline'));
    var line = r.readLine();
    r.close();
    if (line) return line.replace(/\0/g, '');
  } catch (_) {}
  return 'unknown';
}
```

## 验证方式
- 在目标 App 上运行脚本，确认不再出现 TypeError，日志中“存储位置:/data/user/0/<包名>/...”包含正确包名。
- 在应用冷启动与热启动、主进程与子进程场景进行验证，观察至少一种分支能够获取到包名。

## 兼容性与影响
- 适配 Android API 21+；AppGlobals 与 /proc/self/cmdline 在大多数 ROM 可用。
- 若最终返回 "unknown"，仍不会中断脚本执行；如需要可后续在路径拼接处增加对 "unknown" 的处理（可选）。

## 可选优化
- 若仍有个别设备 early-hook 取不到包名，可在 Java.perform 后使用 Java.scheduleOnMainThread 包一层再取包名，以进一步降低 null 概率（本次不改动现有调用时机，仅提供备选）。