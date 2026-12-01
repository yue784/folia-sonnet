package top.izuna.foliamajor.automix

import android.content.Context
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.security.MessageDigest

// android/app/src/main/java/top/izuna/foliamajor/automix/StemSidecar.kt
// 分离的**副产品**落盘：鼓点频带 + 整套曲线。
//
// 解决的问题：同一首歌会跑两遍 SCNet —— 一遍给智能动感（鼓点 + 包络），一遍给
// 「关闭人声」（整曲伴奏 + 清唱）。两遍都整曲解码、都满核推理，只是取走的东西不同。
//
// 而模型本来就一次吐四轨：人声那条路在手里过一遍四轨、只取 vocals 写 AAC，鼓点频带
// 与包络全被扔掉。所以「谁分离，谁顺手算」—— 算出来的这份落在这儿，另一个消费者
// 直接读，不再为此跑第二次模型。
//
// 落盘而不是留在内存：动感那条路是「按需推进」（用户听到哪算到哪），人声那条路是
// 「整曲一次跑完」，两者几乎不会同时结束；一份几百 KB 的文件比一段活着的会话省心得多，
// 也不会因为进程被回收而白算。
//
// 键用**地址的稳定身份**（去掉时效签名），两条路径都能只凭 url 算出来，不需要同一个
// 调用方把 songKey 传过来。

/** 分离副产品。曲线与频带都按各自帧率排好，长度与覆盖时长对齐。 */
internal data class StemSidecarPayload(
    val envelopeFps: Int,
    val curves: Map<String, FloatArray>,
    /** 鼓点频带的帧率是 44100/HOP，除不尽，必须按 Double 存 —— 用 Int 会在整曲上累积出可听的漂移。 */
    val beatFps: Double,
    val bands: List<FloatArray>,
    /** 这份数据覆盖到第几秒。调用方据此判断「够不够用」。 */
    val seconds: Double,
)

internal object StemSidecar {

    private const val MAGIC = 0x46535343 // "FSSC"
    private const val VERSION = 1
    private const val DIR_NAME = "stem-sidecar"

    private fun dir(context: Context): File =
        File(context.cacheDir, DIR_NAME).also { if (!it.exists()) it.mkdirs() }

    /** 地址 → 文件键。同一个直链换了签名参数仍然指向同一个文件。 */
    fun keyFor(url: String): String {
        val identity = top.izuna.foliamajor.player.dsp.InstrumentalStore.stableUrlIdentity(url)
        val digest = MessageDigest.getInstance("MD5").digest(identity.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    fun fileFor(context: Context, url: String): File = File(dir(context), "${keyFor(url)}.bin")

    /**
     * 落一份。
     *
     * 写临时文件再 rename：中途被杀掉时宁可「没有这份」，也不要留半截让下一个消费者
     * 读到长度对不上的曲线 —— 那种错在画面上是「整首歌后半段的曲线全部错位」。
     */
    fun save(context: Context, url: String, payload: StemSidecarPayload): Boolean {
        val target = fileFor(context, url)
        val temp = File(target.parentFile, "${target.name}.tmp")
        return try {
            DataOutputStream(temp.outputStream().buffered()).use { out ->
                out.writeInt(MAGIC)
                out.writeInt(VERSION)
                out.writeDouble(payload.seconds)
                out.writeInt(payload.envelopeFps)
                out.writeInt(payload.curves.size)
                for ((name, data) in payload.curves) {
                    val bytes = name.toByteArray(Charsets.UTF_8)
                    out.writeInt(bytes.size)
                    out.write(bytes)
                    out.writeInt(data.size)
                    for (value in data) out.writeFloat(value)
                }
                out.writeDouble(payload.beatFps)
                out.writeInt(payload.bands.size)
                for (band in payload.bands) {
                    out.writeInt(band.size)
                    for (value in band) out.writeFloat(value)
                }
            }
            target.delete()
            temp.renameTo(target)
        } catch (error: Throwable) {
            android.util.Log.w("Automix", "分离副产品写盘失败：${error.message}")
            temp.delete()
            false
        }
    }

    /**
     * 读一份；没有、写坏了、版本对不上，一律返回 null。
     *
     * 这份数据是从缓存目录读的，可能被别的版本写过、也可能写到一半被清理掉 ——
     * 与云端缓存同一条纪律：不可信输入，形状不对就当没有。
     */
    fun read(context: Context, url: String): StemSidecarPayload? {
        val file = fileFor(context, url)
        if (!file.exists() || file.length() <= 0L) return null
        return try {
            DataInputStream(file.inputStream().buffered()).use { input ->
                if (input.readInt() != MAGIC || input.readInt() != VERSION) return null
                val seconds = input.readDouble()
                val envelopeFps = input.readInt()
                val curveCount = input.readInt()
                if (envelopeFps <= 0 || curveCount !in 1..256) return null
                val curves = LinkedHashMap<String, FloatArray>(curveCount)
                for (index in 0 until curveCount) {
                    val nameBytes = ByteArray(input.readInt())
                    input.readFully(nameBytes)
                    val data = FloatArray(input.readInt())
                    for (at in data.indices) data[at] = input.readFloat()
                    curves[String(nameBytes, Charsets.UTF_8)] = data
                }
                val beatFps = input.readDouble()
                val bandCount = input.readInt()
                if (bandCount < 0 || bandCount > 16) return null
                val bands = ArrayList<FloatArray>(bandCount)
                for (index in 0 until bandCount) {
                    val band = FloatArray(input.readInt())
                    for (at in band.indices) band[at] = input.readFloat()
                    bands.add(band)
                }
                StemSidecarPayload(envelopeFps, curves, beatFps, bands, seconds)
            }
        } catch (error: Throwable) {
            android.util.Log.w("Automix", "分离副产品读取失败，当作没有：${error.message}")
            null
        }
    }

    fun drop(context: Context, url: String) {
        fileFor(context, url).delete()
    }

    /** 清缓存时一起清：它和伴奏文件是同一首歌的副产品，留着只是占空间。 */
    fun clearAll(context: Context) {
        dir(context).listFiles()?.forEach { it.delete() }
    }

    /**
     * 启动时扫一遍，把放太久的清掉。
     *
     * 不按「伴奏还在不在」判：两边的键不是同一个（伴奏按 songKey + 模式，这里按地址身份），
     * 对齐它们要读一遍目录、还要处理没有 songKey 的本地曲目，得不偿失。
     * 按时间最简单：一个月没被读过的，基本也不会再播了 —— 真播到了，重算一次就是。
     */
    fun sweep(context: Context, maxAgeMs: Long = 30L * 24 * 60 * 60 * 1000) {
        val now = System.currentTimeMillis()
        dir(context).listFiles()?.forEach { file ->
            if (now - file.lastModified() > maxAgeMs) file.delete()
        }
    }
}
