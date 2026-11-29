package top.izuna.foliamajor

import android.util.Log
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

import java.io.File
import java.io.FileWriter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * WebView console 日志的落盘插件。
 *
 * 与 FoliaCrashHandler 的分工：那个抓 Kotlin 的未捕获异常，这个收 WebView 里 JS 的 console
 * 行（含 window.onerror / unhandledrejection —— 都由 Web 侧 consoleLogBuffer 全局捕获后批量送
 * 过来）。真机上「歌词不同步 / 某家音源拉不到歌 / 切歌融合 bug」这类问题几乎都发生在 WebView
 * 层，靠崩溃处理器看不到，只有这里的日志能留下来。
 *
 * 落盘位置沿用崩溃报告的约定：应用私有外存 getExternalFilesDir(null)/logs/，可用文件管理器
 * 取出，不需要存储权限。按天滚动 + 单文件上限 + 只留最近若干个，避免长期占用用户空间。
 *
 * 线程安全：Capacitor 的 @PluginMethod 在桥线程上跑，多个 bridge 调用可能并发；写文件用
 * synchronized 串起来，否则同一批行会交错 / 覆盖。这里刻意不做异步队列 —— 写几行文本是毫秒
 * 级，且调用方已经批量合并过（Web 侧 nativeLogTransport），同步写不会拖慢桥线程。
 */
@CapacitorPlugin(name = "FoliaLog")
class FoliaLogPlugin : Plugin() {

    companion object {
        private const val TAG = "FoliaLog"

        /** 单个日志文件多大就换新文件，防止一个长会话把文件写到很大。 */
        private const val MAX_BYTES = 5L * 1024 * 1024
        /** 最多保留几个文件，够覆盖最近几天的问题，又不无限占空间。 */
        private const val KEEP_COUNT = 7

        /** 写文件用的锁，进程内唯一。 */
        private val WRITE_LOCK = Any()
    }

    /** append / export 共用的日志目录，与 FoliaCrashHandler 的 crash/ 平级。 */
    private fun logsDir(): File {
        val base = context?.applicationContext?.getExternalFilesDir(null)
            ?: context?.applicationContext?.filesDir
        return File(base, "logs")
    }

    /**
     * 追加写一批日志行。
     *
     * 每条线带 at（毫秒时间戳）、level、text。这里负责补上人能读的时间戳前缀，Web 侧只管
     * 传原始字段 —— 让时间的格式化只有一处（和崩溃报告一样在原生侧）。
     */
    @PluginMethod
    fun append(call: PluginCall) {
        val lines = call.getArray("lines")
        if (lines == null || lines.length() == 0) {
            val ok = JSObject()
            ok.put("ok", true)
            ok.put("written", 0)
            call.resolve(ok)
            return
        }
        var written = 0
        try {
            synchronized(WRITE_LOCK) {
                val dir = logsDir()
                if (!dir.exists() && !dir.mkdirs()) throw IllegalStateException("cannot create logs dir")
                val file = currentFile(dir)
                FileWriter(file, true).use { writer ->
                    val timeFormat = SimpleDateFormat("HH:mm:ss.SSS", Locale.US)
                    for (index in 0 until lines.length()) {
                        val line = lines.optJSONObject(index) ?: continue
                        val at = line.optLong("at", System.currentTimeMillis())
                        val level = line.optString("level", "log") ?: "log"
                        val text = line.optString("text", "") ?: ""
                        if (text.isEmpty()) continue
                        writer.write(timeFormat.format(Date(at)))
                        writer.write(" [$level] ")
                        writer.write(text)
                        writer.write("\n")
                        written++
                    }
                }
                prune(dir)
            }
            val ok = JSObject()
            ok.put("ok", true)
            ok.put("written", written)
            call.resolve(ok)
        } catch (error: Throwable) {
            Log.w(TAG, "Failed to append runtime log", error)
            call.reject("append failed: ${error.message}")
        }
    }

    /**
     * 手动刷盘入口。FileWriter.use 在 append 里已经每次关闭即刷盘，所以这里没有额外的缓冲
     * 要 flush —— 保留这个方法是为了让 Web 侧 pagehide 前的显式调用有对应，语义是「尽力而为」。
     */
    @PluginMethod
    fun flush(call: PluginCall) {
        val ok = JSObject()
        ok.put("ok", true)
        call.resolve(ok)
    }

    /** 导出用：返回日志目录和里面的文件清单，供崩溃报告 / 导出 UI 引用。 */
    @PluginMethod
    fun export(call: PluginCall) {
        try {
            val dir = logsDir()
            val files = JSArray()
            if (dir.exists()) {
                dir.listFiles()
                    ?.filter { it.isFile && it.name.startsWith("runtime-") && it.name.endsWith(".log") }
                    ?.sortedByDescending { it.lastModified() }
                    ?.forEach { files.put(it.absolutePath) }
            }
            val result = JSObject()
            result.put("root", if (dir.exists()) dir.absolutePath else "")
            result.put("files", files)
            call.resolve(result)
        } catch (error: Throwable) {
            Log.w(TAG, "Failed to export runtime log list", error)
            call.reject("export failed: ${error.message}")
        }
    }

    /** 取当天的文件；当天文件已经超过上限就带一个序号开新文件。 */
    private fun currentFile(dir: File): File {
        val day = SimpleDateFormat("yyyyMMdd", Locale.US).format(Date())
        val base = File(dir, "runtime-$day.log")
        if (!base.exists() || base.length() < MAX_BYTES) return base
        var sequence = 2
        while (true) {
            val next = File(dir, "runtime-$day-$sequence.log")
            if (!next.exists() || next.length() < MAX_BYTES) return next
            sequence++
        }
    }

    /** 只保留最近 KEEP_COUNT 个 runtime 文件，旧的删掉。 */
    private fun prune(dir: File) {
        val files = dir.listFiles()
            ?.filter { it.isFile && it.name.startsWith("runtime-") && it.name.endsWith(".log") }
            ?.sortedByDescending { it.lastModified() }
            ?: return
        if (files.size <= KEEP_COUNT) return
        files.drop(KEEP_COUNT).forEach { it.delete() }
    }
}
